# SolarFlare Backend

Simple Express + MySQL backend for authentication, addresses and orders.

Setup

1. Install dependencies

   ```powershell
   cd solarflare-backend
   npm install
   ```

2. Create a `.env` in the folder (copy from `.env.example`) and set DB credentials and `JWT_SECRET`.

3. Create the database and tables by running the SQL in `schema.sql` (using `mysql` client or a GUI):

   ```powershell
   mysql -u root -p < schema.sql
   ```

4. Start server

   ```powershell
   npm start
   ```

API Endpoints

- POST `/api/auth/signup` { name, email, password }
- POST `/api/auth/login` { email, password } -> returns `{ token, user }`
- POST `/api/address` (Authorization: Bearer <token>) create address
- GET `/api/address` (Authorization) list addresses
- POST `/api/orders` (Authorization) { items: [{product_id, quantity, price}], address_id, total }
- GET `/api/products`
5 start  xamp server 
6 open browser  open local server http://localhost/phpmyadmin/index.php
7 find "import" tab.. chose file schema.sql 
8 open vs code terminal run  cd solarflare-backend to redirect to backend folder 
9 run npm start 
10 open folder frontend and open index.html in browser
11 setup complete🎉🎉