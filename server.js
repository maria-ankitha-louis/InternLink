// =============================================
// server.js — Main Express Server
// InternLink
// =============================================

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
require('dotenv').config();

const app = express();

// =============================================
// IMPORT DATABASE + AUTH
// =============================================

const db = require('./db');
const auth = require('./auth');
const internshipRoutes = require('./internships');

const {
    validateSlots,
    computeFreeAfter,
    uniqueDays,
    matchTime,
    HOUR_MIN
} = require('./timetable');

const pool = db.promisePool;

const PORT = process.env.PORT || 3000;

// =============================================
// AUTH MIDDLEWARE
// =============================================
// IMPORTANT:
// Do NOT use auth.requireAuth blindly.
// Your auth.js may export verifyToken instead.
//
// This safely selects whichever middleware exists.

const verifyToken =
    typeof auth.verifyToken === 'function'
        ? auth.verifyToken
        : null;

const requireAuth =
    typeof auth.requireAuth === 'function'
        ? auth.requireAuth
        : verifyToken;

const requireAdmin =
    typeof auth.requireAdmin === 'function'
        ? auth.requireAdmin
        : function (req, res, next) {

            if (!req.user) {
                return res.status(401).json({
                    success: false,
                    error: 'Authentication required'
                });
            }

            const role = String(req.user.role || '').toLowerCase();

            if (role !== 'admin') {
                return res.status(403).json({
                    success: false,
                    error: 'Admin access required'
                });
            }

            next();
        };

if (typeof requireAuth !== 'function') {
    throw new Error(
        'Authentication middleware is missing. Please make sure auth.js exports verifyToken or requireAuth.'
    );
}

// =============================================
// HELPERS
// =============================================

const asyncHandler = (fn) => (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(next);

function mysqlDateTime(d = new Date()) {
    const p = n => String(n).padStart(2, '0');

    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
           `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const APPLICATION_STATUSES = [
    'Applied',
    'Pending',
    'Shortlisted',
    'Interview',
    'Offer',
    'Accepted',
    'Rejected'
];

// =============================================
// MIDDLEWARE
// =============================================

app.use(cors());

app.use(express.json());

app.use(express.urlencoded({
    extended: true
}));

app.use(express.static(
    path.join(__dirname, 'public')
));
app.get("/api/admin/data", async (req, res) => {

    try {

        console.log("Fetching REAL admin data...");

        // USERS
        const users = await db.query(`
            SELECT
                id,
                name,
                email,
                role,
                last_login
            FROM users
            ORDER BY id DESC
        `);


        // INTERNSHIPS
        const internships = await db.query(`
            SELECT
                id,
                role,
                company,
                location
            FROM internships
            ORDER BY id DESC
        `);


        // APPLICATIONS
        const applications = await db.query(`
            SELECT id
            FROM applications
            ORDER BY id DESC
        `);


        console.log("USERS:", users.length);
        console.log("INTERNSHIPS:", internships.length);
        console.log("APPLICATIONS:", applications.length);


        res.json({

            success: true,

            totalUsers: users.length,

            totalInternships: internships.length,

            totalApplications: applications.length,

            users: users,

            internships: internships

        });

    } catch (error) {

        console.error("ADMIN DATA ERROR:", error);

        res.status(500).json({

            success: false,

            error: error.message

        });

    }

});
// IMPORTANT:
// DO NOT use:
// app.use(auth);
//
// auth.js is being used as an authentication helper,
// not automatically as Express middleware.
//
// Removed because it can cause:
// "Route.get() requires a callback function but got undefined"
// =============================================
// PUBLIC: OPEN INTERNSHIPS (jobs page + dashboard)
// =============================================
// Reads straight from the same table HR posts into.
app.get('/api/internships/open', asyncHandler(async (req, res) => {
    const rows = await db.query(`
        SELECT * FROM internships
         WHERE active = 1 OR active IS NULL
         ORDER BY created_at DESC, id DESC
    `);

    // Students don't need to see the HR contact email
    const internships = rows.map(({ hr_email, ...job }) => job);

    res.json({ success: true, count: internships.length, internships });
}));
// =============================================
// INTERNSHIP ROUTES
// =============================================

app.use('/api', internshipRoutes);

// =============================================
// AUTH — REGISTER STUDENT
// =============================================

app.post('/api/auth/register', async (req, res) => {

    try {

        const {
            name,
            email,
            password,
            phone,
            country,
            city
        } = req.body;

        if (!name || !email || !password) {

            return res.status(400).json({
                success: false,
                error: 'Name, email, and password are required'
            });

        }

        const existing = await db.findOne(
            'users',
            { email }
        );

        if (existing) {

            return res.status(400).json({
                success: false,
                error: 'User already exists'
            });

        }

        const user = await db.insert(
            'users',
            {
                name,
                email,
                password,
                phone: phone || null,
                country: country || null,
                city: city || null,
                role: 'student',
                last_login: null
            }
        );

        console.log(
            `✅ Student registered: ${user.email}`
        );

        const token = auth.generateToken({
            id: user.id,
            email: user.email,
            role: 'student'
        });

        return res.status(201).json({

            success: true,

            message: 'Account created successfully',

            token,

            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: 'student'
            }

        });

    } catch (error) {

        console.error(
            '❌ Registration error:',
            error
        );

        return res.status(500).json({
            success: false,
            error: 'Registration failed'
        });

    }

});

// =============================================
// AUTH — LOGIN
// =============================================

// ============================================================
// LOGIN
// POST /api/auth/login
// ============================================================
app.post('/api/auth/login', async (req, res) => {
    console.log('🔥 LOGIN API WAS CALLED');

    try {

        const {
            email,
            password,
            role
        } = req.body;


        // --------------------------------------------------------
        // BASIC VALIDATION
        // --------------------------------------------------------
        if (!email || !password) {

            return res.status(400).json({
                success: false,
                error: 'Email and password are required'
            });

        }


        // Clean values
        const loginEmail = String(email).trim();

        const loginRole =
            String(role || '')
                .trim()
                .toLowerCase();


        console.log('========================================');
        console.log('LOGIN REQUEST');
        console.log('Email:', loginEmail);
        console.log('Role:', loginRole);
        console.log('========================================');


        // ========================================================
        // ADMIN LOGIN
        // ========================================================
        if (loginRole === 'admin') {

            console.log('🔐 ADMIN LOGIN STARTED');


            // ----------------------------------------------------
            // FIND ORIGINAL ADMIN ACCOUNT
            // ----------------------------------------------------
            const [adminRows] = await pool.query(
                `
                SELECT
                    id,
                    admin_gmail,
                    password,
                    code
                FROM admin_data
                WHERE LOWER(TRIM(admin_gmail)) = LOWER(TRIM(?))
                ORDER BY id ASC
                LIMIT 1
                `,
                [loginEmail]
            );


            console.log(
                'Admin accounts found:',
                adminRows.length
            );


            // ----------------------------------------------------
            // ADMIN NOT FOUND
            // ----------------------------------------------------
            if (adminRows.length === 0) {

                console.log(
                    '❌ Admin account not found'
                );

                return res.status(401).json({
                    success: false,
                    error: 'Invalid admin credentials'
                });

            }


            const admin = adminRows[0];


            console.log(
                'Admin found:',
                admin.admin_gmail
            );


            // ----------------------------------------------------
            // CHECK PASSWORD
            // ----------------------------------------------------
            if (
                String(password) !==
                String(admin.password)
            ) {

                console.log(
                    '❌ Incorrect admin password'
                );

                return res.status(401).json({
                    success: false,
                    error: 'Invalid admin credentials'
                });

            }


            console.log(
                '✅ Admin credentials correct'
            );


            // ====================================================
            // INSERT A NEW LOGIN RECORD
            // ====================================================

            console.log(
                '💾 Storing admin login in database...'
            );


            const [insertResult] = await pool.query(
                `
                INSERT INTO admin_data
                (
                    admin_gmail,
                    password,
                    code,
                    last_login
                )
                VALUES
                (
                    ?,
                    ?,
                    ?,
                    NOW()
                )
                `,
                [
                    admin.admin_gmail,
                    admin.password,
                    admin.code
                ]
            );


            console.log(
                '✅ ADMIN LOGIN STORED'
            );

            console.log(
                'New admin_data ID:',
                insertResult.insertId
            );


            // ----------------------------------------------------
            // GENERATE ADMIN TOKEN
            // ----------------------------------------------------
            const token = auth.generateToken({
                id: admin.id,
                email: admin.admin_gmail,
                role: 'admin'
            });


            // ----------------------------------------------------
            // SEND RESPONSE
            // ----------------------------------------------------
            return res.json({

                success: true,

                token: token,

                role: 'admin',

                name: 'Admin',

                email: admin.admin_gmail,

                message: 'Admin login successful'

            });

        }


        // ========================================================
        // HR / STUDENT LOGIN
        // ========================================================

        const loginType =
            loginRole === 'hr'
                ? 'hr'
                : 'student';


        const table =
            loginType === 'hr'
                ? 'hr'
                : 'users';


        // --------------------------------------------------------
        // FIND USER
        // --------------------------------------------------------
        const user = await db.findOne(
            table,
            {
                email: loginEmail
            }
        );


        // --------------------------------------------------------
        // CHECK CREDENTIALS
        // --------------------------------------------------------
        if (
            !user ||
            String(password) !==
            String(user.password)
        ) {

            return res.status(401).json({
                success: false,
                error: 'Invalid credentials'
            });

        }


        // --------------------------------------------------------
        // UPDATE NORMAL USER / HR LAST LOGIN
        // --------------------------------------------------------
        await db.query(
            `
            UPDATE \`${table}\`
            SET last_login = NOW()
            WHERE id = ?
            `,
            [user.id]
        );


        // --------------------------------------------------------
        // GET LOGIN TIME
        // --------------------------------------------------------
        const loginTime = mysqlDateTime();


        // --------------------------------------------------------
        // GENERATE TOKEN
        // --------------------------------------------------------
        const token = auth.generateToken({

            id: user.id,

            email: user.email,

            role: loginType

        });


        // --------------------------------------------------------
        // RESPONSE
        // --------------------------------------------------------
        return res.json({

            success: true,

            token,

            user: {

                id: user.id,

                name:
                    loginType === 'hr'
                        ? (
                            user.hr_name ||
                            user.contact_name ||
                            user.name ||
                            ''
                        )
                        : user.name,

                email: user.email,

                company:
                    loginType === 'hr'
                        ? (
                            user.company_name ||
                            user.company ||
                            ''
                        )
                        : null,

                role: loginType,

                last_login: loginTime

            }

        });


    } catch (error) {

        console.error(
            '❌ LOGIN DATABASE ERROR:'
        );

        console.error(error);

        return res.status(500).json({

            success: false,

            error: 'Login failed',

            details: error.message

        });

    }

});

// =============================================
// RESUME UPLOAD CONFIGURATION
// =============================================

const resumeDirectory =
    path.join(
        __dirname,
        'public',
        'uploads',
        'resumes'
    );

if (!fs.existsSync(resumeDirectory)) {

    fs.mkdirSync(
        resumeDirectory,
        {
            recursive: true
        }
    );

}

const storage =
    multer.diskStorage({

        destination: (
            req,
            file,
            cb
        ) => {

            cb(
                null,
                resumeDirectory
            );

        },

        filename: (
            req,
            file,
            cb
        ) => {

            const uniqueName =
                Date.now() +
                '-' +
                Math.round(
                    Math.random() * 1E9
                ) +
                path.extname(
                    file.originalname
                );

            cb(
                null,
                uniqueName
            );

        }

    });

const uploadResume =
    multer({

        storage,

        limits: {
            fileSize:
                5 * 1024 * 1024
        },

        fileFilter: (
            req,
            file,
            cb
        ) => {

            const allowed = [
                '.pdf',
                '.doc',
                '.docx'
            ];

            const ext =
                path.extname(
                    file.originalname
                ).toLowerCase();

            if (allowed.includes(ext)) {

                cb(null, true);

            } else {

                cb(
                    new Error(
                        'Only PDF, DOC and DOCX files are allowed.'
                    )
                );

            }

        }

    });

// =============================================
// RESUME UPLOAD ERROR HANDLER
// =============================================

function handleResumeUpload(
    req,
    res,
    next
) {

    uploadResume.single(
        'resume'
    )(
        req,
        res,
        err => {

            if (!err) {
                return next();
            }

            let message =
                err.message;

            if (
                err.code ===
                'LIMIT_UNEXPECTED_FILE'
            ) {

                message =
                    'The file must be sent in a form field named "resume"';

            }

            if (
                err.code ===
                'LIMIT_FILE_SIZE'
            ) {

                message =
                    'Resume must be 5 MB or smaller';

            }

            console.error(
                '❌ Resume upload error:',
                err.message
            );

            return res.status(400).json({

                success: false,

                error: message

            });

        }
    );

}

// =============================================
// APPLICATIONS — SUBMIT
// =============================================

app.post(
    '/api/auth/applications',
    handleResumeUpload,
    async (req, res) => {

        try {

            if (!req.file) {

                return res.status(400).json({

                    success: false,

                    error:
                        'Resume file is required'

                });

            }

            const {
                name,
                phone,
                address
            } = req.body;

            const application =
                await db.insert(
                    'applications',
                    {

                        internship_id:
                            parseInt(
                                req.body.internship_id,
                                10
                            ) || null,

                        student_id:
                            parseInt(
                                req.body.student_id,
                                10
                            ) || null,

                        name:
                            name || null,

                        phone:
                            phone || null,

                        address:
                            address || null,

                        resume_link:
                            '/uploads/resumes/' +
                            req.file.filename,

                        status:
                            'Applied',

                        applied_at:
                            mysqlDateTime()

                    }
                );

            console.log(
                '✅ Application saved:',
                application
            );

            return res.status(201).json({

                success: true,

                message:
                    'Application submitted successfully',

                application

            });

        } catch (error) {

            console.error(
                '❌ Application submit error:',
                error.message
            );

            if (req.file) {

                fs.unlink(
                    req.file.path,
                    () => {}
                );

            }

            return res.status(500).json({

                success: false,

                error:
                    error.message ||
                    'Failed to submit application'

            });

        }

    }
);

// =============================================
// APPLICATIONS — HR VIEW
// =============================================

app.get(
    '/api/auth/applications/hr/:email',
    async (req, res) => {

        try {

            const applications =
                await db.query(
                    `
                    SELECT
                        a.id,
                        a.internship_id,
                        a.student_id,
                        a.name,
                        a.phone,
                        a.address,
                        a.resume_link,
                        a.status,
                        a.applied_at,
                        i.role,
                        i.company
                    FROM applications a
                    LEFT JOIN internships i
                        ON a.internship_id = i.id
                    WHERE
                        i.hr_email = ?
                        OR a.internship_id IS NULL
                    ORDER BY
                        a.applied_at DESC
                    `,
                    [req.params.email]
                );

            return res.json({

                success: true,

                applications

            });

        } catch (error) {

            console.error(
                '❌ Get HR applications error:',
                error
            );

            return res.status(500).json({

                success: false,

                error:
                    'Failed to load applications'

            });

        }

    }
);

// =============================================
// APPLICATIONS — UPDATE STATUS
// =============================================

async function updateApplicationStatus(
    req,
    res
) {

    try {

        const {
            status
        } = req.body;

        if (
            !APPLICATION_STATUSES.includes(
                status
            )
        ) {

            return res.status(400).json({

                success: false,

                error:
                    'Invalid application status'

            });

        }

        const existing =
            await db.findOne(
                'applications',
                {
                    id: req.params.id
                }
            );

        if (!existing) {

            return res.status(404).json({

                success: false,

                error:
                    'Application not found'

            });

        }

        await db.updateOne(
            'applications',
            {
                id: req.params.id
            },
            {
                status
            }
        );

        return res.json({

            success: true,

            message:
                'Application status updated',

            application: {
                ...existing,
                status
            }

        });

    } catch (error) {

        console.error(
            '❌ Update application error:',
            error
        );

        return res.status(500).json({

            success: false,

            error:
                'Failed to update application'

        });

    }

}

app.patch(
    '/api/auth/applications/:id',
    updateApplicationStatus
);

app.put(
    '/api/applications/:id/status',
    updateApplicationStatus
);

// =============================================
// APPLICATIONS — STUDENT VIEW
// =============================================

app.get(
    '/api/auth/applications/:studentId',
    async (req, res) => {

        try {

            const applications =
                await db.query(
                    `
                    SELECT
                        a.id,
                        a.internship_id,
                        a.student_id,
                        a.name,
                        a.resume_link,
                        a.resume_link AS resume,
                        a.status,
                        a.applied_at,
                        i.role,
                        i.company,
                        i.location
                    FROM applications a
                    LEFT JOIN internships i
                        ON a.internship_id = i.id
                    WHERE
                        a.student_id = ?
                    ORDER BY
                        a.applied_at DESC
                    `,
                    [req.params.studentId]
                );

            return res.json(
                applications
            );

        } catch (error) {

            console.error(
                '❌ Applications fetch error:',
                error
            );

            return res.status(500).json({

                success: false,

                error:
                    'Failed to fetch applications'

            });

        }

    }
);

// =============================================
// TIMETABLE — LOAD
// =============================================



// =============================================
// TIMETABLE — MYSQL
// =============================================

function normalizeTime(value) {
    if (value === null || value === undefined) return null;

    const text = String(value).trim();

    if (/^\d{2}:\d{2}:\d{2}$/.test(text)) {
        return text;
    }

    if (/^\d{1,2}:\d{2}$/.test(text)) {
        const [h, m] = text.split(':').map(Number);

        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
            return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
        }
    }

    return null;
}

function normalizeDay(day) {
    const value = String(day || '').trim().toLowerCase();

    const days = {
        mon: 'Monday',
        monday: 'Monday',

        tue: 'Tuesday',
        tues: 'Tuesday',
        tuesday: 'Tuesday',

        wed: 'Wednesday',
        wednesday: 'Wednesday',

        thu: 'Thursday',
        thur: 'Thursday',
        thurs: 'Thursday',
        thursday: 'Thursday',

        fri: 'Friday',
        friday: 'Friday',

        sat: 'Saturday',
        saturday: 'Saturday',

        sun: 'Sunday',
        sunday: 'Sunday'
    };

    return days[value] || null;
}


// =============================================
// GET STUDENT TIMETABLE
// =============================================

async function getStudentTimetable(studentId) {

    const [rows] = await pool.execute(
        `
        SELECT
            id,
            student_id,
            day_name,
            TIME_FORMAT(start_time, '%H:%i') AS start_time,
            TIME_FORMAT(end_time, '%H:%i') AS end_time,
            created_at
        FROM timetable
        WHERE student_id = ?
        ORDER BY
            FIELD(
                day_name,
                'Monday',
                'Tuesday',
                'Wednesday',
                'Thursday',
                'Friday',
                'Saturday',
                'Sunday'
            ),
            start_time
        `,
        [studentId]
    );

    return rows;
}


// =============================================
// SAVE / UPDATE TIMETABLE
// =============================================

async function saveTimetable(req, res) {

    const studentId = req.user.id;

    let timetable = [];

    // Accept:
    // { timetable: [...] }
    if (Array.isArray(req.body.timetable)) {
        timetable = req.body.timetable;
    }

    // Also accept:
    // { slots: [...] }
    else if (Array.isArray(req.body.slots)) {
        timetable = req.body.slots;
    }

    console.log('====================================');
    console.log('TIMETABLE SAVE');
    console.log('Student ID:', studentId);
    console.log('Received slots:', timetable.length);
    console.log('====================================');


    // Convert data into database format

    const slots = timetable.map(slot => {

        return {
            day_name: normalizeDay(
                slot.day_name ||
                slot.day ||
                slot.dayName
            ),

            start_time: normalizeTime(
                slot.start_time ||
                slot.start ||
                slot.startTime
            ),

            end_time: normalizeTime(
                slot.end_time ||
                slot.end ||
                slot.endTime
            )
        };

    });


    // Validate

    for (const slot of slots) {

        if (
            !slot.day_name ||
            !slot.start_time ||
            !slot.end_time
        ) {

            return res.status(400).json({
                success: false,
                error:
                    'Invalid timetable data. ' +
                    'Each slot needs day, start time and end time.'
            });

        }

        if (slot.start_time >= slot.end_time) {

            return res.status(400).json({
                success: false,
                error:
                    'Start time must be before end time.'
            });

        }

    }


    const connection = await pool.getConnection();

    try {

        await connection.beginTransaction();


        // =========================================
        // IMPORTANT:
        // DELETE OLD TIMETABLE FIRST
        // =========================================

        await connection.execute(
            `
            DELETE FROM timetable
            WHERE student_id = ?
            `,
            [studentId]
        );


        // =========================================
        // INSERT NEW TIMETABLE
        // =========================================

        for (const slot of slots) {

            await connection.execute(
                `
                INSERT INTO timetable
                (
                    student_id,
                    day_name,
                    start_time,
                    end_time
                )
                VALUES (?, ?, ?, ?)
                `,
                [
                    studentId,
                    slot.day_name,
                    slot.start_time,
                    slot.end_time
                ]
            );

        }


        await connection.commit();


        // Get the newly saved timetable

        const savedTimetable =
            await getStudentTimetable(studentId);


        console.log(
            `✅ Timetable saved for student ${studentId}`
        );

        console.log(
            `✅ ${savedTimetable.length} timetable rows`
        );


        return res.json({

            success: true,

            message:
                'Timetable saved successfully',

            timetable: savedTimetable

        });


    } catch (error) {

        await connection.rollback();

        console.error(
            '❌ Timetable save error:',
            error
        );

        return res.status(500).json({

            success: false,

            error:
                'Failed to save timetable',

            details: error.message

        });


    } finally {

        connection.release();

    }

}


// =============================================
// SAVE TIMETABLE
// =============================================

app.post(
    '/api/timetable',
    auth.verifyToken,
    saveTimetable
);


// =============================================
// GET TIMETABLE
// =============================================

app.get(
    '/api/timetable',
    auth.verifyToken,
    async (req, res) => {

        try {

            const timetable =
                await getStudentTimetable(req.user.id);

            res.json({

                success: true,

                timetable

            });

        } catch (error) {

            console.error(
                '❌ Get timetable error:',
                error
            );

            res.status(500).json({

                success: false,

                error:
                    'Failed to load timetable'

            });

        }

    }
);


// =============================================
// DELETE TIMETABLE
// =============================================

app.delete(
    '/api/timetable',
    auth.verifyToken,
    async (req, res) => {

        try {

            await pool.execute(
                `
                DELETE FROM timetable
                WHERE student_id = ?
                `,
                [req.user.id]
            );

            res.json({

                success: true,

                message:
                    'Timetable deleted successfully'

            });

        } catch (error) {

            console.error(
                '❌ Delete timetable error:',
                error
            );

            res.status(500).json({

                success: false,

                error:
                    'Failed to delete timetable'

            });

        }

    }
);
// =============================================
// STUDENT — MATCHED INTERNSHIPS
// =============================================

app.get(
    '/api/auth/internships',
    requireAuth,
    asyncHandler(
        async (req, res) => {

            const userId =
                req.user.id;

            const q =
                (
                    req.query.q || ''
                )
                .trim()
                .toLowerCase();

            const [summRows] =
                await pool.execute(
                    `
                    SELECT
                        free_after,
                        free_hours_per_week
                    FROM timetable_summary
                    WHERE user_id = ?
                    `,
                    [userId]
                );

            const summary =
                summRows[0] || {

                    free_after:
                        HOUR_MIN,

                    free_hours_per_week:
                        0

                };

            const [postings] =
                await pool.execute(
                    `
                    SELECT
                        id,
                        role,
                        company,
                        location,
                        hours,
                        duration,
                        pay,
                        skills,
                        description,
                        start_time AS startTime
                    FROM internships
                    WHERE active = 1
                      AND (
                            start_time IS NULL
                            OR start_time >= ?
                      )
                    ORDER BY created_at DESC
                    `,
                    [summary.free_after]
                );

            const scored =
                postings.map(
                    p => {

                        const skillsArr =
                            (p.skills || '')
                            .split(',')
                            .map(
                                s =>
                                    s.trim()
                                    .toLowerCase()
                            )
                            .filter(Boolean);

                        const tm =
                            matchTime(
                                summary,
                                p
                            );

                        const skillScore =
                            q
                                ? (
                                    skillsArr.some(
                                        s =>
                                            s.includes(q)
                                    )
                                        ? 50
                                        : 0
                                )
                                : 0;

                        return {

                            ...p,

                            skills:
                                skillsArr,

                            _time:
                                tm,

                            _totalScore:
                                tm.score +
                                skillScore

                        };

                    }
                );

            const filtered =
                q

                    ? scored.filter(
                        p =>
                            p.skills.some(
                                s =>
                                    s.includes(q)
                            ) ||
                            (
                                p.role || ''
                            )
                            .toLowerCase()
                            .includes(q)
                    )

                    : scored;

            filtered.sort(
                (a, b) =>
                    b._totalScore -
                    a._totalScore
            );

            return res.json({

                ok: true,

                count:
                    filtered.length,

                freeAfter:
                    summary.free_after,

                postings:
                    filtered

            });

        }
    )
);

// =============================================
// HR — SIGNUP
// =============================================

app.post(
    '/api/hr',
    async (req, res) => {

        try {

            const {
                company_name,
                hr_name,
                email,
                password
            } = req.body;

            if (
                !company_name ||
                !hr_name ||
                !email ||
                !password
            ) {

                return res.status(400).json({

                    success: false,

                    error:
                        'All HR fields are required'

                });

            }

            const existing =
                await db.findOne(
                    'hr',
                    { email }
                );

            if (existing) {

                return res.status(409).json({

                    success: false,

                    error:
                        'HR account already exists'

                });

            }

            const hr =
                await db.insert(
                    'hr',
                    {

                        company_name,

                        hr_name,

                        email,

                        password,

                        last_login:
                            null

                    }
                );

            // FIX:
            // Removed the broken code that tried to update
            // last_login AFTER the response using `hr`.

            return res.status(201).json({

                success: true,

                message:
                    'HR account created successfully',

                hr

            });

        } catch (error) {

            console.error(
                '❌ HR registration error:',
                error
            );

            return res.status(500).json({

                success: false,

                error:
                    'Failed to create HR account'

            });

        }

    }
);

// =============================================
// HR — CREATE INTERNSHIP
// =============================================

app.post(
    '/api/internships',
    async (req, res) => {

        try {

            const {
                company,
                role,
                location,
                hours,
                duration,
                pay,
                skills,
                skills_learn,
                earliest_start,
                description,
                hr_email,
                start_time
            } = req.body;

            if (
                !company ||
                !role ||
                !location ||
                !hours ||
                !duration ||
                !pay
            ) {

                return res.status(400).json({

                    success: false,

                    error:
                        'Please fill in all required internship fields'

                });

            }

            const parsedStart =
                parseInt(
                    start_time,
                    10
                );

            const internship =
                await db.insert(
                    'internships',
                    {

                        company,

                        role,

                        location,

                        hours,

                        duration,

                        pay,

                        skills:
                            Array.isArray(skills)
                                ? skills.join(', ')
                                : (
                                    skills ||
                                    null
                                ),

                        skills_learn:
                            Array.isArray(
                                skills_learn
                            )
                                ? skills_learn.join(', ')
                                : (
                                    skills_learn ||
                                    null
                                ),

                        earliest_start:
                            earliest_start ||
                            null,

                        description:
                            description ||
                            null,

                        hr_email:
                            hr_email ||
                            null,

                        start_time:
                            Number.isInteger(
                                parsedStart
                            )
                                ? parsedStart
                                : null,

                        active:
                            true

                    }
                );

            return res.status(201).json({

                success: true,

                message:
                    'Internship posted successfully',

                internship

            });

        } catch (error) {

            console.error(
                '❌ CREATE INTERNSHIP ERROR:',
                error
            );

            return res.status(500).json({

                success: false,

                error:
                    error.message ||
                    'Database error'

            });

        }

    }
);

// =============================================
// HR — GET MY INTERNSHIPS
// =============================================

app.get(
    '/api/internships/hr/:email',
    async (req, res) => {

        try {

            const internships =
                await db.query(
                    `
                    SELECT
                        id,
                        company,
                        role,
                        location,
                        hours,
                        duration,
                        pay,
                        earliest_start,
                        skills,
                        skills_learn,
                        description,
                        active,
                        created_at,
                        hr_email
                    FROM internships
                    WHERE hr_email = ?
                    ORDER BY created_at DESC
                    `,
                    [
                        req.params.email
                    ]
                );

            return res.json({

                success: true,

                internships

            });

        } catch (error) {

            console.error(
                '❌ Get HR internships error:',
                error
            );

            return res.status(500).json({

                success: false,

                error:
                    'Failed to load internships'

            });

        }

    }
);



// =============================================
// ADMIN — RECENT USERS
// =============================================

app.get(
    '/api/admin/recent-users',
    requireAuth,
    requireAdmin,
    async (req, res) => {

        try {

            const [studentRows] =
                await pool.query(
                    `
                    SELECT
                        id,
                        name,
                        email,
                        role,
                        last_login,
                        created_at
                    FROM users
                    ORDER BY
                        last_login DESC
                    LIMIT 20
                    `
                );

            const [hrRows] =
                await pool.query(
                    `
                    SELECT
                        id,
                        hr_name,
                        email,
                        company_name,
                        last_login,
                        created_at
                    FROM hr
                    ORDER BY
                        last_login DESC
                    LIMIT 20
                    `
                );

            const students =
                studentRows.map(
                    u => ({

                        id:
                            `student-${u.id}`,

                        name:
                            u.name,

                        email:
                            u.email,

                        role:
                            u.role === 'admin'
                                ? 'Admin'
                                : 'Student',

                        company:
                            '',

                        last_login:
                            u.last_login,

                        created_at:
                            u.created_at

                    })
                );

            const hrUsers =
                hrRows.map(
                    u => ({

                        id:
                            `hr-${u.id}`,

                        name:
                            u.hr_name,

                        email:
                            u.email,

                        role:
                            'HR',

                        company:
                            u.company_name,

                        last_login:
                            u.last_login,

                        created_at:
                            u.created_at

                    })
                );

            const users =
                [
                    ...students,
                    ...hrUsers
                ]
                .sort(
                    (a, b) =>
                        new Date(
                            b.last_login || 0
                        ).getTime() -
                        new Date(
                            a.last_login || 0
                        ).getTime()
                );

            return res.json({

                success: true,

                users:
                    users.slice(0, 20)

            });

        } catch (error) {

            console.error(
                '❌ Recent users error:',
                error
            );

            return res.status(500).json({

                success: false,

                error:
                    'Unable to load recent users'

            });

        }

    }
);

// =============================================
// ADMIN — ONLINE USERS
// =============================================

app.get(
    '/api/admin/online-users',
    requireAuth,
    requireAdmin,
    async (req, res) => {

        try {

            const [studentRows] =
                await pool.query(
                    `
                    SELECT
                        id,
                        name,
                        email,
                        last_login
                    FROM users
                    WHERE
                        last_login IS NOT NULL
                        AND last_login >=
                            DATE_SUB(
                                NOW(),
                                INTERVAL 5 MINUTE
                            )
                    ORDER BY
                        last_login DESC
                    `
                );

            const [hrRows] =
                await pool.query(
                    `
                    SELECT
                        id,
                        hr_name,
                        email,
                        company_name,
                        last_login
                    FROM hr
                    WHERE
                        last_login IS NOT NULL
                        AND last_login >=
                            DATE_SUB(
                                NOW(),
                                INTERVAL 5 MINUTE
                            )
                    ORDER BY
                        last_login DESC
                    `
                );

            const students =
                studentRows.map(
                    u => ({

                        id:
                            `student-${u.id}`,

                        name:
                            u.name,

                        email:
                            u.email,

                        role:
                            'Student',

                        company:
                            '',

                        last_login:
                            u.last_login

                    })
                );

            const hrUsers =
                hrRows.map(
                    u => ({

                        id:
                            `hr-${u.id}`,

                        name:
                            u.hr_name,

                        email:
                            u.email,

                        role:
                            'HR',

                        company:
                            u.company_name,

                        last_login:
                            u.last_login

                    })
                );

            const users =
                [
                    ...students,
                    ...hrUsers
                ];

            return res.json({

                success: true,

                count:
                    users.length,

                users

            });

        } catch (error) {

            console.error(
                '❌ Online users error:',
                error
            );

            return res.status(500).json({

                success: false,

                error:
                    'Unable to load online users'

            });

        }

    }
);

// =============================================
// ADMIN — DASHBOARD STATS
// =============================================

// ============================================================
// GET /api/admin/stats
// Admin Dashboard Statistics
// ============================================================
app.get(
    '/api/admin/stats',
    requireAuth,
    requireAdmin,
    async (req, res) => {

        try {

            // ====================================================
            // 1. TOTAL USERS
            // Students + HR
            // ====================================================

            const [totalRows] = await pool.query(`
                SELECT
                    (
                        SELECT COUNT(*)
                        FROM users
                    )
                    +
                    (
                        SELECT COUNT(*)
                        FROM hr
                    ) AS totalUsers
            `);

            const totalUsers = Number(
                totalRows[0]?.totalUsers || 0
            );


            // ====================================================
            // 2. TOTAL APPLICATIONS
            // ====================================================

            const [applicationRows] = await pool.query(`
                SELECT
                    COUNT(*) AS totalApplications
                FROM applications
            `);

            const totalApplications = Number(
                applicationRows[0]?.totalApplications || 0
            );


            // ====================================================
            // 3. APPLICATION FUNNEL
            // Uses applications.status
            // ====================================================

            const [funnelRows] = await pool.query(`
                SELECT
                    status,
                    COUNT(*) AS count
                FROM applications
                GROUP BY status
            `);


            // Default values
            const funnel = {
                Applied: 0,
                Pending: 0,
                Shortlisted: 0,
                Interview: 0,
                Offer: 0,
                Accepted: 0,
                Rejected: 0
            };


            // Match database status with dashboard status
            for (const row of funnelRows) {

                const databaseStatus = String(
                    row.status || ''
                ).trim();

                const key = Object.keys(funnel).find(
                    k =>
                        k.toLowerCase() ===
                        databaseStatus.toLowerCase()
                );

                if (key) {
                    funnel[key] = Number(
                        row.count || 0
                    );
                }
            }


            // ====================================================
            // 4. TOP INTERNSHIPS
            // Based on number of applications
            // ====================================================

            let topInternships = [];

            try {

                const [topRows] = await pool.query(`
                    SELECT
                        i.id,
                        i.role,
                        i.company,
                        COUNT(a.id) AS applicants

                    FROM internships i

                    LEFT JOIN applications a
                        ON a.internship_id = i.id

                    GROUP BY
                        i.id,
                        i.role,
                        i.company

                    ORDER BY
                        applicants DESC,
                        i.id DESC

                    LIMIT 5
                `);


                topInternships = topRows.map(row => ({
                    role: row.role || 'Unknown',

                    company: row.company || 'Unknown',

                    applicants: Number(
                        row.applicants || 0
                    )
                }));


            } catch (error) {

                console.error(
                    'Top internships error:',
                    error.message
                );

                // Keep dashboard working even if
                // the internship query fails.
                topInternships = [];
            }


            // ====================================================
            // 5. ACTIVITY
            //
            // Currently returning an empty array because
            // activity_log is not required by this dashboard.
            // ====================================================

            const activity = [];


            // ====================================================
            // 6. SEND RESPONSE
            // ====================================================

            return res.json({

                success: true,

                totalUsers,

                totalApplications,

                funnel,

                topInternships,

                activity

            });


        } catch (error) {

            console.error(
                '❌ Admin stats error:',
                error
            );


            return res.status(500).json({

                success: false,

                error: 'Failed to load admin statistics'

            });

        }
    }
);          
// =============================================
// LOGOUT
// =============================================

app.post(
    '/api/logout',
    (req, res) => {

        return res.json({

            success: true,

            message:
                'Logged out successfully'

        });

    }
);

// =============================================
// USER PROFILE
// =============================================

app.get(
    '/api/users/profile',
    requireAuth,
    async (req, res) => {

        try {

            const user =
                await db.findOne(
                    'users',
                    {
                        id:
                            req.user.id
                    }
                );

            if (!user) {

                return res.status(404).json({

                    success: false,

                    error:
                        'User not found'

                });

            }

            const {
                password,
                ...profile
            } = user;

            return res.json(
                profile
            );

        } catch (error) {

            console.error(
                '❌ Profile error:',
                error
            );

            return res.status(500).json({

                success: false,

                error:
                    'Failed to fetch profile'

            });

        }

    }
);

// =============================================
// SCHEMA HELPERS
// =============================================

async function ensureLastLoginColumns() {

    for (
        const table of [
            'users',
            'hr'
        ]
    ) {

        try {

            await db.query(
                `
                ALTER TABLE
                    \`${table}\`
                ADD COLUMN
                    last_login
                    TIMESTAMP NULL
                    DEFAULT NULL
                `
            );

            console.log(
                `✅ Added last_login to ${table}`
            );

        } catch (error) {

            if (
                error.code ===
                'ER_DUP_FIELDNAME'
            ) {

                console.log(
                    `ℹ️ ${table}.last_login already exists`
                );

            } else {

                console.error(
                    `Could not add ${table}.last_login:`,
                    error.message
                );

            }

        }

    }

}

// =============================================
// GET COLUMN
// =============================================

async function getColumn(
    table,
    column
) {

    const [
        rows
    ] =
        await pool.query(
            `
            SHOW COLUMNS
            FROM \`${table}\`
            LIKE '${column}'
            `
        );

    return rows[0] || null;

}

// =============================================
// ENSURE COLUMN
// =============================================

async function ensureColumn(
    table,
    column,
    ddl
) {

    const exists =
        await getColumn(
            table,
            column
        );

    if (!exists) {

        await pool.query(
            `
            ALTER TABLE
                \`${table}\`
            ADD COLUMN
                \`${column}\`
                ${ddl}
            `
        );

        console.log(
            `✅ Added ${table}.${column}`
        );

    }

}

// =============================================
// MAKE COLUMN NULLABLE
// =============================================

async function makeNullable(
    table,
    column
) {

    const info =
        await getColumn(
            table,
            column
        );

    if (
        info &&
        info.Null === 'NO' &&
        info.Key !== 'PRI'
    ) {

        await pool.query(
            `
            ALTER TABLE
                \`${table}\`
            MODIFY
                \`${column}\`
                ${info.Type}
                NULL
            `
        );

        console.log(
            `✅ ${table}.${column} is nullable`
        );

    }

}

// =============================================
// ENSURE TABLES
// =============================================

async function ensureTables() {

    try {

        // =====================================
        // TIMETABLE SLOTS
        // =====================================

        await pool.query(
            `
            CREATE TABLE IF NOT EXISTS timetable_slots (

                id
                    INT AUTO_INCREMENT
                    PRIMARY KEY,

                user_id
                    INT NOT NULL,

                day_of_week
                    VARCHAR(3)
                    NOT NULL,

                \`hour\`
                    TINYINT
                    NOT NULL,

                UNIQUE KEY
                    uq_user_slot
                    (
                        user_id,
                        day_of_week,
                        \`hour\`
                    )

            )
            `
        );

        // =====================================
        // TIMETABLE SUMMARY
        // =====================================

        await pool.query(
            `
            CREATE TABLE IF NOT EXISTS timetable_summary (

                user_id
                    INT NOT NULL
                    PRIMARY KEY,

                free_after
                    TINYINT
                    NOT NULL
                    DEFAULT ${Number(HOUR_MIN) || 8},

                free_hours_per_week
                    INT
                    NOT NULL
                    DEFAULT 0,

                free_days
                    VARCHAR(50)
                    NOT NULL
                    DEFAULT '',

                updated_at
                    TIMESTAMP
                    NOT NULL
                    DEFAULT CURRENT_TIMESTAMP
                    ON UPDATE CURRENT_TIMESTAMP

            )
            `
        );

        // =====================================
        // APPLICATIONS
        // =====================================

        await pool.query(
            `
            CREATE TABLE IF NOT EXISTS applications (

                id
                    INT AUTO_INCREMENT
                    PRIMARY KEY,

                internship_id
                    INT NULL,

                student_id
                    INT NULL,

                name
                    VARCHAR(255)
                    NULL,

                phone
                    VARCHAR(50)
                    NULL,

                address
                    VARCHAR(500)
                    NULL,

                resume_link
                    VARCHAR(500)
                    NULL,

                status
                    VARCHAR(30)
                    NOT NULL
                    DEFAULT 'Applied',

                applied_at
                    DATETIME
                    NULL
                    DEFAULT CURRENT_TIMESTAMP

            )
            `
        );

        await ensureColumn(
            'applications',
            'internship_id',
            'INT NULL'
        );

        await ensureColumn(
            'applications',
            'student_id',
            'INT NULL'
        );

        await ensureColumn(
            'applications',
            'name',
            'VARCHAR(255) NULL'
        );

        await ensureColumn(
            'applications',
            'phone',
            'VARCHAR(50) NULL'
        );

        await ensureColumn(
            'applications',
            'address',
            'VARCHAR(500) NULL'
        );

        await ensureColumn(
            'applications',
            'resume_link',
            'VARCHAR(500) NULL'
        );

        await ensureColumn(
            'applications',
            'status',
            "VARCHAR(30) NOT NULL DEFAULT 'Applied'"
        );

        await ensureColumn(
            'applications',
            'applied_at',
            'DATETIME NULL DEFAULT CURRENT_TIMESTAMP'
        );

        await makeNullable(
            'applications',
            'internship_id'
        );

        await makeNullable(
            'applications',
            'student_id'
        );

        await makeNullable(
            'applications',
            'resume'
        );

        // =====================================
        // FIX ENUM STATUS
        // =====================================

        const statusColumn =
            await getColumn(
                'applications',
                'status'
            );

        if (
            statusColumn &&
            /^enum/i.test(
                statusColumn.Type
            )
        ) {

            await pool.query(
                `
                ALTER TABLE applications
                MODIFY status
                VARCHAR(30)
                NOT NULL
                DEFAULT 'Applied'
                `
            );

            console.log(
                '✅ applications.status converted to VARCHAR'
            );

        }

        // =====================================
        // INTERNSHIP START TIME
        // =====================================

        await ensureColumn(
            'internships',
            'start_time',
            'TINYINT NULL'
        );

        console.log(
            '✅ Database tables verified'
        );

    } catch (error) {

        console.error(
            '❌ ensureTables failed:',
            error.message
        );

    }

}

// =============================================
// 404 API HANDLER
// =============================================

app.use(
    '/api',
    (req, res) => {

        return res.status(404).json({

            success: false,

            error:
                'API route not found',

            path:
                req.originalUrl

        });

    }
);

// =============================================
// ERROR HANDLER
// =============================================

app.use(
    (err, req, res, next) => {

        console.error(
            '❌ Unhandled server error:',
            err
        );

        if (
            res.headersSent
        ) {

            return next(err);

        }

        return res.status(500).json({

            success: false,

            ok: false,

            error:
                err.message ||
                'Internal server error'

        });

    }
);
// ===============================
// SIMPLE ADMIN DATA
// ===============================
app.get("/api/admin/data", async (req, res) => {

    try {

        // Get users
        const users = await db.query(`
            SELECT
                id,
                fullname,
                email,
                role,
                last_login
            FROM users
            ORDER BY id DESC
        `);


        // Get internships
        const internships = await db.query(`
            SELECT *
            FROM internships
            ORDER BY id DESC
        `);


        // Get applications
        const applications = await db.query(`
            SELECT id
            FROM applications
        `);


        res.json({

            success: true,

            totalUsers: users.length,

            totalInternships:
                internships.length,

            totalApplications:
                applications.length,

            users: users,

            internships: internships

        });

    }

    catch (error) {

        console.error(
            "ADMIN DATA ERROR:",
            error
        );

        res.status(500).json({

            success: false,

            error: error.message

        });

    }

});

// =============================================
// START SERVER
// =============================================

app.listen(
    PORT,
    async () => {

        console.log(
            `🚀 Server running on http://localhost:${PORT}`
        );

        try {

            const isConnected =
                await db.checkConnection();

            if (!isConnected) {

                console.error(
                    '❌ Database connection failed'
                );

                return;

            }

            console.log(
                '✅ Database connected successfully'
            );

            await db.initializeDatabase();

            await ensureLastLoginColumns();

            await ensureTables();

            console.log(
                '✅ Server initialization complete'
            );

        } catch (error) {

            console.error(
                '❌ Server initialization error:',
                error
            );

        }

    }
);

    