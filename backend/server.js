import 'dotenv/config';
import mongoose from 'mongoose';
import app from './app.js';
import connectDB from './config/db.js';
import { startMonitoring } from './routes/workspace.js';

await connectDB();
if (process.env.NODE_ENV === 'production' && mongoose.connection.readyState !== 1) {
  throw new Error('Production requires a MongoDB connection.');
}
const worker = startMonitoring();
const server = app.listen(process.env.PORT || 5000, () => {
  console.info('Unshell API listening on port', server.address().port);
});
function stop() {
  clearInterval(worker);
  server.close(() => mongoose.disconnect());
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
