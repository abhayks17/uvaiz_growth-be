import pupaRoutes from './routes/pupaRoutes.js';

export default function registerPupaPlugin(app) {
  app.use('/api/pupa', pupaRoutes);
}
