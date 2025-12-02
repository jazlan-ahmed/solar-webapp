const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('./db');
const fs = require('fs').promises;
const path = require('path');

dotenv.config();

const app = express();
app.use(cors());
app.use(bodyParser.json());

const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret';

function generateToken(user) {
  return jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
}

// Signup
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'Email and password required' });

    const [rows] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (rows.length) return res.status(409).json({ message: 'Email already registered' });

    const password_hash = await bcrypt.hash(password, 10);
    const [result] = await pool.execute(
      'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
      [name || null, email, password_hash]
    );

    const user = { id: result.insertId, email };
    const token = generateToken(user);
    res.json({ token, user: { id: user.id, email } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'Email and password required' });

    const [rows] = await pool.execute('SELECT id, email, password_hash, name FROM users WHERE email = ?', [email]);
    if (!rows.length) return res.status(401).json({ message: 'Invalid credentials' });

    const user = rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ message: 'Invalid credentials' });

    const token = generateToken(user);
    res.json({ token, user: { id: user.id, email: user.email, name: user.name } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Middleware to protect routes
function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ message: 'Authorization required' });
  const parts = header.split(' ');
  if (parts.length !== 2) return res.status(401).json({ message: 'Invalid auth header' });
  const token = parts[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
}

// Address endpoints
app.post('/api/address', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { label, line1, line2, city, state, postal_code, country } = req.body;
    const [result] = await pool.execute(
      `INSERT INTO addresses (user_id, label, line1, line2, city, state, postal_code, country)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, label || null, line1 || null, line2 || null, city || null, state || null, postal_code || null, country || null]
    );
    res.json({ id: result.insertId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

app.get('/api/address', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const [rows] = await pool.execute('SELECT id, label, line1, line2, city, state, postal_code, country FROM addresses WHERE user_id = ?', [userId]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Place order
app.post('/api/orders', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { items, address_id, total } = req.body;
    if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ message: 'No items' });

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [ord] = await conn.execute('INSERT INTO orders (user_id, address_id, total, contact_number) VALUES (?, ?, ?, ?)', [userId, address_id || null, total || 0, req.body.contact_number || null]);
      const orderId = ord.insertId;
      const itemPromises = items.map(it => {
        return conn.execute('INSERT INTO order_items (order_id, product_id, quantity, price) VALUES (?, ?, ?, ?)', [orderId, it.product_id, it.quantity, it.price]);
      });
      await Promise.all(itemPromises);
      await conn.commit();
      res.json({ orderId });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Products
app.get('/api/products', async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT id, name, price, description FROM products');
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Schema ensure
async function ensureSchema() {
  try {
    const [rows] = await pool.execute("SHOW TABLES LIKE 'orders'");
    if (!rows || rows.length === 0) {
      console.log('Orders table missing — running schema.sql to create tables...');
      const sql = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8');
      await pool.query(sql);
      console.log('Schema applied successfully.');
    } else {
      console.log('Schema looks present.');
    }
    // ensure orders.contact_number column exists (add if missing)
    try {
      const [cols] = await pool.execute("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'contact_number'", [process.env.DB_NAME || 'solarflare']);
      if (!cols || cols.length === 0) {
        console.log('Adding contact_number column to orders table...');
        await pool.execute("ALTER TABLE orders ADD COLUMN contact_number VARCHAR(50) NULL");
        console.log('contact_number column added.');
      }
    } catch (err) {
      console.error('Error checking/adding contact_number column:', err.message || err);
    }
  } catch (err) {
    console.error('Error ensuring schema:', err);
    throw err;
  }
}

const PORT = process.env.PORT || 4000;
ensureSchema().then(() => {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}).catch(err => {
  console.error('Failed to initialize database schema. Exiting.');
  process.exit(1);
});
