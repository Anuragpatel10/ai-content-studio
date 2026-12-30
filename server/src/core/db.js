import mongoose from 'mongoose';

/** The MongoDB of the studio: the one on this computer, unless MONGODB_URI names another. */
export const databaseUri = () => process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/content_studio';

export async function connect() {
  try { await mongoose.connect(databaseUri(), { serverSelectionTimeoutMS: 8000 }); } catch (e) {
    // The address can hold a password, so it is not shown.
    throw new Error(process.env.MONGODB_URI ? `The MongoDB in MONGODB_URI does not answer: ${e.message}` : 'MongoDB does not answer on this computer. Start it with: sudo systemctl start mongod', { cause: e.name });
  }
}

export const disconnect = () => mongoose.disconnect();
