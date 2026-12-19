import mongoose from "mongoose";

function formatSafeMongoTarget(mongoUri) {
  try {
    const parsed = new URL(mongoUri);
    const dbName = parsed.pathname.replace(/^\//, "") || "(default)";
    return `${parsed.host}/${dbName}`;
  } catch {
    return "(configured MONGODB_URI)";
  }
}

export async function connectDB(mongoUri, options = {}) {
  const target = formatSafeMongoTarget(mongoUri);
  try {
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 5000,
      ...options,
    });
  } catch (err) {
    const error = new Error(
      `Cannot connect to MongoDB (${target}): ${err.message}. Verify MongoDB is running and MONGODB_URI is reachable.`
    );
    error.code = "DATABASE_UNAVAILABLE";
    error.cause = err;
    throw error;
  }

  let hello;
  try {
    hello = await mongoose.connection.db.admin().command({ hello: 1 });
  } catch (err) {
    await mongoose.disconnect().catch(() => {});
    const error = new Error(
      `MongoDB readiness check failed (${target}): ${err.message}`
    );
    error.code = "DATABASE_UNAVAILABLE";
    error.cause = err;
    throw error;
  }

  const isReplicaSet = Boolean(hello.setName) || hello.msg === "isdbgrid";

  if (!isReplicaSet) {
    await mongoose.disconnect().catch(() => {});
    const error = new Error(
      "MongoDB replica set is required for StockSpot transactions (no setName and not Atlas mongos). Start mongod with --replSet rs0 and initialize it with rs.initiate()."
    );
    error.code = "REPLICA_SET_REQUIRED";
    throw error;
  }

  return hello;
}
