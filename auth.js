const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const db = require('./db'); // adjust path if your db file lives elsewhere

const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const TOKEN_EXPIRY = '7d';
const SALT_ROUNDS = 10;

// Hash password using bcrypt
async function hashPassword(password) {
    return bcrypt.hash(password, SALT_ROUNDS);
}

// Compare plain password with hashed password
async function verifyPassword(plainPassword, storedPassword) {
    return bcrypt.compare(plainPassword, storedPassword);
}

// Generate JWT
function generateToken(payload) {
    return jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });
}

// Middleware to verify JWT
function verifyToken(req, res, next) {
    const header = req.headers.authorization || '';

    if (!header.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'No token provided' });
    }

    const token = header.substring(7);

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (err) {
        res.status(401).json({ error: 'Invalid token' });
    }
}

// Middleware to require admin role.
// Must run AFTER verifyToken so req.user is set.
function requireAdmin(req, res, next) {
    if (!req.user || !req.user.id) {
        return res.status(401).json({ error: 'Not authenticated' });
    }

    db.query('SELECT role FROM users WHERE id = ?', [req.user.id])
        .then(([rows]) => {
            const role = rows[0] && rows[0].role;
            if (role !== 'admin') {
                return res.status(403).json({ error: 'Admin only' });
            }
            next();
        })
        .catch((err) => {
            console.error('requireAdmin error:', err);
            res.status(500).json({ error: 'Server error' });
        });
}

// ---- Routes ----

router.post('/api/signup', async (req, res) => {
    const { email, password, confirmPassword, name, phone, country, city } = req.body;

    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }
    if (password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
        return res.status(400).json({ error: 'Passwords do not match' });
    }

    try {
        const [existing] = await db.query(
            'SELECT id FROM users WHERE email = ?',
            [email]
        );
        if (existing.length > 0) {
            return res.status(409).json({ error: 'An account with this email already exists' });
        }

        const hashed = await hashPassword(password);

        const [result] = await db.query(
            `INSERT INTO users (email, password, name, phone, country, city, role, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'student', NOW())`,
            [
                email,
                hashed,
                name    || null,
                phone   || null,
                country || null,
                city    || null
            ]
        );

        const token = generateToken({
            id:    result.insertId,
            email,
            name:  name || null,
            role:  'student'
        });

        res.status(201).json({
            success: true,
            token,
            user: {
                id:    result.insertId,
                email,
                name:  name || null,
                role:  'student'
            }
        });
    } catch (err) {
        console.error('Signup error:', err);
        res.status(500).json({ error: 'Something went wrong creating the account' });
    }
});

router.post('/api/login', async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            error: 'Email and password are required'
        });
    }

    try {
        const [rows] = await db.query(
            'SELECT id, email, password, name, role, company FROM users WHERE email = ?',
            [email]
        );

        if (rows.length === 0) {
            return res.status(401).json({
                error: 'Invalid email or password'
            });
        }

        const user = rows[0];

        // Compare entered password with the stored bcrypt hash
        const match = await verifyPassword(password, user.password);
        if (!match) {
            return res.status(401).json({
                error: 'Invalid email or password'
            });
        }

        const token = generateToken({
            id:      user.id,
            email:   user.email,
            name:    user.name,
            role:    user.role || 'student',
            company: user.company || null
        });

        res.status(200).json({
            success: true,
            token,
            user: {
                id:      user.id,
                email:   user.email,
                name:    user.name,
                role:    user.role || 'student',
                company: user.company || null
            }
        });

    } catch (err) {
        console.error('Login error:', err);

        res.status(500).json({
            error: 'Something went wrong logging in'
        });
    }
});

module.exports = router;
module.exports.hashPassword = hashPassword;
module.exports.verifyPassword = verifyPassword;
module.exports.generateToken = generateToken;
module.exports.verifyToken = verifyToken;
module.exports.requireAdmin = requireAdmin;