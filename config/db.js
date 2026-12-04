import dns from 'dns';
import mongoose from 'mongoose';

const configureDnsForSrv = (uri) => {
  if (!uri.startsWith('mongodb+srv://')) return;
  const current = dns.getServers();
  const onlyLoopback =
    current.length === 0 ||
    current.every((ip) => ip === '127.0.0.1' || ip === '::1' || ip === '0.0.0.0');

  if (onlyLoopback) {
    const fallbackServers = (process.env.DNS_SERVERS || '8.8.8.8,1.1.1.1')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    dns.setServers(fallbackServers);
  }
};

const connectDB = async () => {
  const uri = process.env.MONGO_URI || process.env.mongo_uri;

  if (!uri) {
    throw new Error('MongoDB connection string is missing. Set MONGO_URI (or mongo_uri) in be/.env');
  }

  configureDnsForSrv(uri);

  const conn = await mongoose.connect(uri);
  console.log(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
  return conn;
};

export default connectDB;
