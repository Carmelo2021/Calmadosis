import mongoose from 'mongoose';

let isConnected = false;

export async function connectToMongo(): Promise<void> {
  if (isConnected) return;

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error(
      'MONGODB_URI no está definida. Configúrala en tu archivo .env con tu cadena de MongoDB Atlas.'
    );
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10_000,
  });

  isConnected = true;
  console.log('[CalmaDosis API] Conectado a MongoDB Atlas');
}
