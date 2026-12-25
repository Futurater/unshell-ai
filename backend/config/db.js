import mongoose from 'mongoose';

export default async function connectDB() {
  if (process.env.MONGO_URI) {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  } else {
    console.warn('MONGO_URI missing. Only guest investigations are available.');
  }
}
