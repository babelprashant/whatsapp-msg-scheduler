const express = require('express');
const multer = require('multer');
const path = require('path');
const winston = require('winston');
const fs = require('fs-extra');
const { generateImage } = require('./services/imageService');
const { sendWhatsAppMessage } = require('./services/whatsappService');

const router = express.Router();

// Configure Winston logger
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'goodmorning-routes' },
  transports: [
    new winston.transports.Console({
      format: winston.format.simple()
    })
  ],
});

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = path.join(__dirname, '../uploads');
    fs.ensureDirSync(uploadPath);
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    // Generate unique filename with timestamp
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `user-photo-${uniqueSuffix}${ext}`);
  }
});

// File filter to allow only images
const fileFilter = (req, file, cb) => {
  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
  
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    const error = new Error('Invalid file type. Only JPEG, PNG, GIF, and WebP images are allowed.');
    error.status = 400;
    cb(error, false);
  }
};

const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
    files: 1
  }
});

// Validation middleware
class ValidationService {
  static validatePhoneNumber(phone) {
    // Basic phone number validation (should include country code)
    const phoneRegex = /^\d{10,15}$/;
    return phoneRegex.test(phone.replace(/\D/g, ''));
  }

  static sanitizePhoneNumber(phone) {
    // Remove all non-digit characters and ensure it starts with country code
    const cleaned = phone.replace(/\D/g, '');
    // If it doesn't start with a country code, assume Indian number
    if (cleaned.length === 10) {
      return '91' + cleaned;
    }
    return cleaned;
  }
}

// Registration endpoint
router.post('/register', upload.single('photo'), async (req, res) => {
  try {
    const { phone, name } = req.body;
    const photoFile = req.file;

    logger.info('Registration attempt', { phone, hasPhoto: !!photoFile });

    // Validate required fields
    if (!phone) {
      return res.status(400).json({
        success: false,
        error: 'Phone number is required'
      });
    }

    if (!photoFile) {
      return res.status(400).json({
        success: false,
        error: 'Photo upload is required'
      });
    }

    // Validate and sanitize phone number
    const sanitizedPhone = ValidationService.sanitizePhoneNumber(phone);
    
    if (!ValidationService.validatePhoneNumber(sanitizedPhone)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid phone number format. Please include country code (e.g., 919876543210)'
      });
    }

    // Store user data (in a real app, this would go to a database)
    const userData = {
      phone: sanitizedPhone,
      name: name || 'User',
      photoPath: photoFile.path,
      registeredAt: new Date().toISOString(),
      active: true
    };

    // Save user data to a simple JSON file (replace with database in production)
    const usersFilePath = path.join(__dirname, '../users.json');
    let users = {};
    
    try {
      if (await fs.pathExists(usersFilePath)) {
        users = await fs.readJson(usersFilePath);
      }
    } catch (error) {
      logger.warn('Could not read existing users file, creating new one');
    }

    users[sanitizedPhone] = userData;
    await fs.writeJson(usersFilePath, users, { spaces: 2 });

    logger.info('User registered successfully', { phone: sanitizedPhone });

    // Generate good morning image
    let generatedImagePath;
    try {
      generatedImagePath = await generateImage(photoFile.path, name || 'User');
      logger.info('Image generated successfully', { imagePath: generatedImagePath });
    } catch (error) {
      logger.error('Error generating image:', error);
      return res.status(500).json({
        success: false,
        error: 'Failed to generate good morning image',
        details: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }

    // Send WhatsApp message
    try {
      const result = await sendWhatsAppMessage(sanitizedPhone, generatedImagePath, name || 'User');
      
      if (result.success) {
        logger.info('WhatsApp message sent successfully', { phone: sanitizedPhone });
        
        res.status(201).json({
          success: true,
          message: 'Registration successful! Good morning message sent to WhatsApp.',
          data: {
            phone: sanitizedPhone,
            name: userData.name,
            imageGenerated: true,
            messageSent: true,
            registeredAt: userData.registeredAt
          }
        });
      } else {
        logger.warn('WhatsApp message failed to send', { phone: sanitizedPhone, error: result.error });
        
        res.status(201).json({
          success: true,
          message: 'Registration successful! However, WhatsApp message could not be sent.',
          data: {
            phone: sanitizedPhone,
            name: userData.name,
            imageGenerated: true,
            messageSent: false,
            registeredAt: userData.registeredAt,
            whatsappError: result.error
          }
        });
      }
    } catch (error) {
      logger.error('Error sending WhatsApp message:', error);
      
      res.status(201).json({
        success: true,
        message: 'Registration successful! However, WhatsApp message could not be sent.',
        data: {
          phone: sanitizedPhone,
          name: userData.name,
          imageGenerated: true,
          messageSent: false,
          registeredAt: userData.registeredAt,
          whatsappError: error.message
        }
      });
    }

  } catch (error) {
    logger.error('Registration error:', error);
    
    // Clean up uploaded file if registration fails
    if (req.file && req.file.path) {
      try {
        await fs.remove(req.file.path);
        logger.info('Cleaned up uploaded file after error');
      } catch (cleanupError) {
        logger.error('Error cleaning up uploaded file:', cleanupError);
      }
    }

    res.status(500).json({
      success: false,
      error: 'Registration failed',
      message: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
    });
  }
});

// Get user information endpoint (optional utility endpoint)
router.get('/user/:phone', async (req, res) => {
  try {
    const { phone } = req.params;
    const sanitizedPhone = ValidationService.sanitizePhoneNumber(phone);
    
    const usersFilePath = path.join(__dirname, '../users.json');
    
    if (!(await fs.pathExists(usersFilePath))) {
      return res.status(404).json({
        success: false,
        error: 'No users found'
      });
    }

    const users = await fs.readJson(usersFilePath);
    const user = users[sanitizedPhone];
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    // Remove sensitive information
    const { photoPath, ...safeUserData } = user;
    
    res.json({
      success: true,
      data: {
        ...safeUserData,
        hasPhoto: !!photoPath
      }
    });
    
  } catch (error) {
    logger.error('Error fetching user:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch user information'
    });
  }
});

// Test endpoint for generating and sending a message manually
router.post('/test-send/:phone', async (req, res) => {
  try {
    const { phone } = req.params;
    const sanitizedPhone = ValidationService.sanitizePhoneNumber(phone);
    
    const usersFilePath = path.join(__dirname, '../users.json');
    
    if (!(await fs.pathExists(usersFilePath))) {
      return res.status(404).json({
        success: false,
        error: 'No users found'
      });
    }

    const users = await fs.readJson(usersFilePath);
    const user = users[sanitizedPhone];
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    // Generate new image
    const generatedImagePath = await generateImage(user.photoPath, user.name);
    
    // Send WhatsApp message
    const result = await sendWhatsAppMessage(sanitizedPhone, generatedImagePath, user.name);
    
    res.json({
      success: true,
      message: 'Test message sent',
      data: {
        phone: sanitizedPhone,
        messageSent: result.success,
        error: result.error || null
      }
    });
    
  } catch (error) {
    logger.error('Error in test send:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to send test message'
    });
  }
});

// Error handling middleware specific to multer
router.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    let message = 'File upload error';
    let status = 400;

    switch (error.code) {
      case 'LIMIT_FILE_SIZE':
        message = 'File too large. Maximum size is 5MB.';
        break;
      case 'LIMIT_FILE_COUNT':
        message = 'Too many files. Only one file allowed.';
        break;
      case 'LIMIT_UNEXPECTED_FILE':
        message = 'Unexpected file field. Use "photo" field name.';
        break;
    }

    return res.status(status).json({
      success: false,
      error: message
    });
  }

  next(error);
});

module.exports = router; 