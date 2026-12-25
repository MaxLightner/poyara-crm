import 'dotenv/config';
import { bootstrapOwner } from '../server/auth.ts';
const account = bootstrapOwner({
  email: process.env.POYARA_OWNER_EMAIL,
  name: process.env.POYARA_OWNER_NAME,
  password: process.env.POYARA_OWNER_PASSWORD,
});
console.log('Owner created:', account.email);
