import { app } from './app.js';
import { env } from './config/env.js';

app.listen(env.PORT, () => console.log(`Sistema em http://localhost:${env.PORT}`));
