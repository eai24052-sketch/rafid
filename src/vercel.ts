import { getRequestListener } from '@hono/node-server';
import { environment } from './environment.ts';
import app from './index.ts';

const env = environment();
export default getRequestListener(request => app.fetch(request, env));
