import { pool } from '../../config/database.js';
import { createUser } from '../../modules/users/users.service.js';
import { createUserSchema } from '../../modules/users/users.validation.js';

const { ADMIN_NAME: name, ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
try {
  const { rowCount } = await pool.query("SELECT 1 FROM users WHERE role = 'ADMIN' AND active");
  if (rowCount) console.log('Já existe um administrador; nada foi alterado.');
  else {
    await createUser(createUserSchema.parse({ name, email, password, role: 'ADMIN' }));
    console.log('Administrador criado.');
  }
} finally {
  await pool.end();
}
