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

  let hasDbInUri = false;
  try {
    const parsed = new URL(uri);
    hasDbInUri = parsed.pathname.replace(/^\/+/, '').length > 0;
  } catch {
    hasDbInUri = false;
  }

  await mongoose.connect(uri, {
    ...(hasDbInUri ? {} : { dbName: process.env.MONGODB_DB_NAME || 'calmadosis' }),
    serverSelectionTimeoutMS: 10_000,
  });

  isConnected = true;
  console.log(`[CalmaDosis API] Conectado a MongoDB Atlas (BD: ${mongoose.connection.name})`);
}
