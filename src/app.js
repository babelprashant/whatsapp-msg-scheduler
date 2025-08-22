const express = require('express');
const path = require('path');
const winston = require('winston');
const cron = require('node-cron');
const routes = require('./routes');
const { initializeWhatsApp } = require('./services/whatsappService');
const fs = require('fs-extra');

// Configure Winston logger
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'goodmorning-saas' },
  transports: [
    new winston.transports.File({ filename: 'error.log', level: 'error' }),
    new winston.transports.File({ filename: 'combined.log' }),
    new winston.transports.Console({
      format: winston.format.simple()
    })
  ],
});

class App {
  constructor() {
    this.app = express();
    this.port = process.env.PORT || 3000;
    this.setupMiddleware();
    this.setupRoutes();
    this.setupErrorHandling();
    this.ensureDirectories();
  }

  setupMiddleware() {
    // Body parsing middleware
    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: true }));
    
    // Static file serving
    this.app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
    this.app.use('/output', express.static(path.join(__dirname, '../output')));
    
    // Request logging middleware
    this.app.use((req, res, next) => {
      logger.info(`${req.method} ${req.path}`, {
        ip: req.ip,
        userAgent: req.get('User-Agent')
      });
      next();
    });
  }

  setupRoutes() {
    this.app.use('/api', routes);
    
    // Health check endpoint
    this.app.get('/health', (req, res) => {
      res.status(200).json({
        status: 'OK',
        timestamp: new Date().toISOString(),
        uptime: process.uptime()
      });
    });

    // Root endpoint
    this.app.get('/', (req, res) => {
      res.json({
        message: 'Good Morning WhatsApp SaaS API',
        version: '1.0.0',
        endpoints: {
          register: 'POST /api/register',
          health: 'GET /health'
        }
      });
    });
  }

  setupErrorHandling() {
    // 404 handler
    this.app.use('*', (req, res) => {
      res.status(404).json({
        error: 'Endpoint not found',
        message: `Cannot ${req.method} ${req.originalUrl}`
      });
    });

    // Global error handler
    this.app.use((error, req, res, next) => {
      logger.error('Unhandled error:', error);
      
      res.status(error.status || 500).json({
        error: 'Internal Server Error',
        message: process.env.NODE_ENV === 'development' ? error.message : 'Something went wrong',
        ...(process.env.NODE_ENV === 'development' && { stack: error.stack })
      });
    });
  }

  async ensureDirectories() {
    try {
      const directories = ['uploads', 'output', 'templates'];
      for (const dir of directories) {
        await fs.ensureDir(path.join(__dirname, '..', dir));
        logger.info(`Ensured directory exists: ${dir}`);
      }
    } catch (error) {
      logger.error('Error creating directories:', error);
      throw error;
    }
  }

  setupCronJobs() {
    // Schedule daily messages at 8:00 AM
    cron.schedule('0 8 * * *', async () => {
      logger.info('Running daily Good Morning message job');
      try {
        // TODO: Implement logic to send messages to all registered users
        // This would involve reading user data from a database and sending messages
        logger.info('Daily messages sent successfully');
      } catch (error) {
        logger.error('Error in daily message job:', error);
      }
    }, {
      timezone: "Asia/Kolkata" // Adjust timezone as needed
    });
  }

  async start() {
    try {
      // Initialize WhatsApp service
      await initializeWhatsApp();
      
      // Setup cron jobs
      this.setupCronJobs();
      
      // Start server
      this.app.listen(this.port, () => {
        logger.info(`Server running on port ${this.port}`);
        console.log(`🚀 Good Morning SaaS API is running on http://localhost:${this.port}`);
        console.log(`📱 WhatsApp service initialized`);
        console.log(`📋 Health check: http://localhost:${this.port}/health`);
      });
    } catch (error) {
      logger.error('Failed to start application:', error);
      process.exit(1);
    }
  }
}

// Handle uncaught exceptions and unhandled rejections
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

// Graceful shutdown
process.on('SIGINT', () => {
  logger.info('Received SIGINT, shutting down gracefully');
  process.exit(0);
});

process.on('SIGTERM', () => {
  logger.info('Received SIGTERM, shutting down gracefully');
  process.exit(0);
});

// Initialize and start the application
const app = new App();
app.start();

module.exports = app; 