const databaseName = process.env.MONGODB_DATABASE;
const applicationUsername = process.env.MONGODB_APP_USERNAME;
const applicationPassword = process.env.MONGODB_APP_PASSWORD;

if (!databaseName || !applicationUsername || !applicationPassword) {
  throw new Error("MongoDB application user configuration is incomplete");
}

db.getSiblingDB(databaseName).createUser({
  user: applicationUsername,
  pwd: applicationPassword,
  roles: [{ role: "readWrite", db: databaseName }],
});
