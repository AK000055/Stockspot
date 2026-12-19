import mongoose from "mongoose";

export async function connectDB(mongoUri, options = {}) {
  await mongoose.connect(mongoUri, options);
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  const isReplicaSet = Boolean(hello.setName) || hello.msg === "isdbgrid";

  if (!isReplicaSet) {
    console.error(
      "MongoDB replica set is required for StockSpot transactions (no setName and not Atlas mongos). Start mongod with --replSet rs0 and initialize it with rs.initiate()."
    );
    await mongoose.disconnect();
    process.exit(1);
  }

  return hello;
}
