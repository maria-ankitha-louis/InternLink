// =============================================
// db.js — MySQL database layer
// Provides same interface as JSON version
// =============================================
const mysql = require('mysql2');
require('dotenv').config();

// Create connection pool
const pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'internlink',

    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,

    connectTimeout: 10000
});

const promisePool = pool.promise();
// =============================================
// Initialize Database Tables
// =============================================

async function initializeDatabase() {
    try {

        // Users
       await promisePool.query(`
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    fullname VARCHAR(100) NOT NULL,
    email VARCHAR(100) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    phone VARCHAR(20),
    college VARCHAR(150),
    country VARCHAR(100),
    city VARCHAR(100),
    role ENUM('student','admin') DEFAULT 'student',
    last_login DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
)
`);

        // HR
     await promisePool.query(`
CREATE TABLE IF NOT EXISTS hr (
    id INT AUTO_INCREMENT PRIMARY KEY,
    company_name VARCHAR(150) NOT NULL,
    hr_name VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    last_login DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
)
`);
        // Internships
await promisePool.query(`
  CREATE TABLE IF NOT EXISTS internships (
    id INT AUTO_INCREMENT PRIMARY KEY,
    company VARCHAR(150) NOT NULL,
    role VARCHAR(200) NOT NULL,
    location VARCHAR(150),
    hours VARCHAR(50),
    duration VARCHAR(50),
    pay VARCHAR(50),
    skills_required TEXT,
    skills_learn TEXT,
    earliest_start VARCHAR(10),
    description TEXT,
    hr_email VARCHAR(100),
    active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )
`);

        // Applications
await promisePool.query(`
    CREATE TABLE IF NOT EXISTS applications (
        id INT AUTO_INCREMENT PRIMARY KEY,

        internship_id INT NOT NULL,

        student_id INT NOT NULL,

        phone VARCHAR(20),

        resume_link TEXT,

        status VARCHAR(50) DEFAULT 'Applied',

        applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

        FOREIGN KEY (internship_id)
        REFERENCES internships(id)
        ON DELETE CASCADE,

        FOREIGN KEY (student_id)
        REFERENCES users(id)
        ON DELETE CASCADE
    )
`);

        // Timetable
        await promisePool.query(`
        CREATE TABLE IF NOT EXISTS timetable (
            id INT AUTO_INCREMENT PRIMARY KEY,
            student_id INT NOT NULL,
            day_name VARCHAR(20),
            start_time TIME,
            end_time TIME,
            FOREIGN KEY (student_id)
            REFERENCES users(id)
            ON DELETE CASCADE
        )
        `);

        // Metrics
        await promisePool.query(`
        CREATE TABLE IF NOT EXISTS metrics (
            id INT AUTO_INCREMENT PRIMARY KEY,
            metric_name VARCHAR(100),
            metric_value INT DEFAULT 0
        )
        `);
        //admin_data
        await promisePool.query(`

    CREATE TABLE IF NOT EXISTS admin_data (

        id INT AUTO_INCREMENT PRIMARY KEY,

        admin_gmail VARCHAR(255) NOT NULL UNIQUE,

        password VARCHAR(255) NOT NULL,

        code VARCHAR(100) NOT NULL,

        last_login DATETIME NULL

    )

`);

        console.log("✅ Database initialized successfully.");

    } catch (err) {
        console.error("❌ Database initialization failed");
        console.error(err);
    }
}

// ============= Table Mapping =============
const TABLES = {
    users: 'users',
    hr: 'hr',
    postings: 'internships',
    applications: 'applications',
    timetables: 'timetable',
    metrics: 'metrics',
    admin_data: 'admin_data'
};

// ============= Generic CRUD Operations =============

/**
 * Insert a record
 */
async function insert(collection, record) {
    const table = TABLES[collection];
    if (!table) throw new Error(`Unknown collection: ${collection}`);

    const { id, ...data } = record;
    const fields = Object.keys(data);
    // mysql2 throws "Bind parameters must not contain undefined" if any
    // value is undefined, so coerce missing/optional fields to null.
    const values = Object.values(data).map(v => (v === undefined ? null : v));
    const placeholders = fields.map(() => '?').join(', ');
    
    const query = `INSERT INTO ${table} (${fields.join(', ')}) VALUES (${placeholders})`;
    
    try {
        const [result] = await promisePool.query(query, values);
        return { ...record, id: result.insertId };
    } catch (error) {
        console.error(`Error inserting into ${table}:`, error);
        throw error;
    }
}

/**
 * Find all records
 */
async function findAll(collection, predicate = null) {
    const table = TABLES[collection];
    if (!table) throw new Error(`Unknown collection: ${collection}`);
    
    try {
        const [rows] = await promisePool.query(`SELECT * FROM ${table}`);
        
        if (predicate && typeof predicate === 'function') {
            return rows.filter(predicate);
        }
        return rows;
    } catch (error) {
        console.error(`Error finding all in ${table}:`, error);
        throw error;
    }
}

/**
 * Find one record
 */
async function findOne(collection, predicate) {
    const table = TABLES[collection];
    if (!table) throw new Error(`Unknown collection: ${collection}`);
    
    try {
        // If predicate is a function, filter in JS
        if (typeof predicate === 'function') {
            const [rows] = await promisePool.query(`SELECT * FROM ${table}`);
            return rows.find(predicate) || null;
        }
        
        // If predicate is an object, build WHERE clause
        if (typeof predicate === 'object' && predicate !== null) {
            const conditions = Object.keys(predicate)
                .map(key => `${key} = ?`)
                .join(' AND ');
            const values = Object.values(predicate);
            
            const query = `SELECT * FROM ${table} WHERE ${conditions} LIMIT 1`;
            const [rows] = await promisePool.query(query, values);
            return rows[0] || null;
        }
        
        throw new Error('Predicate must be a function or object');
    } catch (error) {
        console.error(`Error finding one in ${table}:`, error);
        throw error;
    }
}

/**
 * Update one record
 */
async function updateOne(collection, predicate, updates) {
    const table = TABLES[collection];
    if (!table) throw new Error(`Unknown collection: ${collection}`);
    
    try {
        let record;
        if (typeof predicate === 'function') {
            const [rows] = await promisePool.query(`SELECT * FROM ${table}`);
            record = rows.find(predicate);
        } else if (typeof predicate === 'object' && predicate !== null) {
            const conditions = Object.keys(predicate)
                .map(key => `${key} = ?`)
                .join(' AND ');
            const values = Object.values(predicate);
            const [rows] = await promisePool.query(
                `SELECT * FROM ${table} WHERE ${conditions} LIMIT 1`,
                values
            );
            record = rows[0] || null;
        } else {
            throw new Error('Predicate must be a function or object');
        }
        
        if (!record) return null;
        
        // Detect primary key dynamically (id, user_id, hr_id, etc.)
        const primaryKeyField = record.id !== undefined ? 'id' 
                              : record.admin_id !== undefined ? 'admin_id'
                              : record.user_id !== undefined ? 'user_id' 
                              : 'id';

        const primaryKeyValue = record[primaryKeyField];

        const updateFields = Object.keys(updates);
        const setClause = updateFields.map(key => `${key} = ?`).join(', ');
        const values = Object.values(updates);
        values.push(primaryKeyValue);
        
        const query = `UPDATE ${table} SET ${setClause} WHERE ${primaryKeyField} = ?`;
        await promisePool.query(query, values);
        
        return { ...record, ...updates };
    } catch (error) {
        console.error(`Error updating in ${table}:`, error);
        throw error;
    }
}
/**
 * Remove one record
 */
async function removeOne(collection, predicate) {
    const table = TABLES[collection];
    if (!table) throw new Error(`Unknown collection: ${collection}`);
    
    try {
        // Find the record first
        let record;
        if (typeof predicate === 'function') {
            const [rows] = await promisePool.query(`SELECT * FROM ${table}`);
            record = rows.find(predicate);
        } else if (typeof predicate === 'object' && predicate !== null) {
            const conditions = Object.keys(predicate)
                .map(key => `${key} = ?`)
                .join(' AND ');
            const values = Object.values(predicate);
            const [rows] = await promisePool.query(
                `SELECT * FROM ${table} WHERE ${conditions} LIMIT 1`,
                values
            );
            record = rows[0] || null;
        } else {
            throw new Error('Predicate must be a function or object');
        }
        
        if (!record) return false;
        
        await promisePool.query(`DELETE FROM ${table} WHERE id = ?`, [record.id]);
        return true;
    } catch (error) {
        console.error(`Error removing from ${table}:`, error);
        throw error;
    }
}

/**
 * Execute raw SQL query
 */
async function query(sql, params = []) {
    try {
        const [rows] = await promisePool.query(sql, params);
        return rows;
    } catch (error) {
        console.error('Error executing query:', error);
        throw error;
    }
}

/**
 * Get a connection for transactions
 */
async function getConnection() {
    return await promisePool.getConnection();
}

/**
 * Check if database connection is alive
 */
async function checkConnection() {

    try {

        const connection = await promisePool.getConnection();

        await connection.query("SELECT 1");

        console.log("✅ Connected to MySQL");

        connection.release();

        return true;

    } catch (err) {

        console.error("❌ Database connection failed");
        console.error(err);

        return false;

    }

}
module.exports = {
    initializeDatabase,
    insert,
    findAll,
    findOne,
    updateOne,
    removeOne,
    query,
    getConnection,
    checkConnection,
    pool,
    promisePool,
    TABLES
};