const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const path = require('path');
const fs = require('fs-extra');
const winston = require('winston');

// Configure Winston logger
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'whatsapp-service' },
  transports: [
    new winston.transports.Console({
      format: winston.format.simple()
    })
  ],
});

class WhatsAppService {
  constructor() {
    this.client = null;
    this.isReady = false;
    this.isInitializing = false;
    this.initializationPromise = null;
    this.sessionPath = path.join(__dirname, '../../.wwebjs_auth');
  }

  /**
   * Initialize WhatsApp client
   */
  async initialize() {
    if (this.isReady) {
      logger.info('WhatsApp client already ready');
      return true;
    }

    if (this.isInitializing) {
      logger.info('WhatsApp client already initializing, waiting...');
      return await this.initializationPromise;
    }

    this.isInitializing = true;
    
    this.initializationPromise = this._performInitialization();
    
    try {
      const result = await this.initializationPromise;
      this.isInitializing = false;
      return result;
    } catch (error) {
      this.isInitializing = false;
      throw error;
    }
  }

  async _performInitialization() {
    try {
      logger.info('Initializing WhatsApp client...');

      // Create client with local authentication
      this.client = new Client({
        authStrategy: new LocalAuth({
          dataPath: this.sessionPath
        }),
        puppeteer: {
          headless: true,
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--single-process',
            '--disable-gpu'
          ]
        }
      });

      // Set up event listeners
      this.setupEventListeners();

      // Initialize the client
      await this.client.initialize();
      
      // Wait for ready state
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('WhatsApp initialization timeout'));
        }, 120000); // 2 minutes timeout

        this.client.once('ready', () => {
          clearTimeout(timeout);
          this.isReady = true;
          logger.info('WhatsApp client is ready!');
          resolve(true);
        });

        this.client.once('auth_failure', (message) => {
          clearTimeout(timeout);
          logger.error('WhatsApp authentication failed:', message);
          reject(new Error(`WhatsApp authentication failed: ${message}`));
        });
      });

    } catch (error) {
      logger.error('Error initializing WhatsApp client:', error);
      this.isReady = false;
      throw error;
    }
  }

  /**
   * Set up event listeners for WhatsApp client
   */
  setupEventListeners() {
    this.client.on('qr', (qr) => {
      logger.info('WhatsApp QR Code received, please scan:');
      console.log('\n📱 Please scan this QR code with your WhatsApp mobile app:\n');
      qrcode.generate(qr, { small: true });
      console.log('\n⚡ Waiting for QR code scan...\n');
    });

    this.client.on('authenticated', () => {
      logger.info('WhatsApp client authenticated successfully');
      console.log('✅ WhatsApp authenticated successfully!');
    });

    this.client.on('auth_failure', (message) => {
      logger.error('WhatsApp authentication failed:', message);
      console.log('❌ WhatsApp authentication failed:', message);
    });

    this.client.on('ready', () => {
      this.isReady = true;
      logger.info('WhatsApp client is ready to send messages');
      console.log('🚀 WhatsApp client is ready to send messages!');
    });

    this.client.on('disconnected', (reason) => {
      this.isReady = false;
      logger.warn('WhatsApp client disconnected:', reason);
      console.log('⚠️  WhatsApp client disconnected:', reason);
      
      // Attempt to reconnect
      setTimeout(() => {
        if (!this.isReady) {
          logger.info('Attempting to reconnect WhatsApp client...');
          this.initialize().catch(error => {
            logger.error('Failed to reconnect WhatsApp client:', error);
          });
        }
      }, 5000);
    });

    this.client.on('message', (message) => {
      logger.debug('Received WhatsApp message:', {
        from: message.from,
        body: message.body?.substring(0, 50) + '...'
      });
    });

    this.client.on('message_create', (message) => {
      if (message.fromMe) {
        logger.debug('Sent WhatsApp message:', {
          to: message.to,
          body: message.body?.substring(0, 50) + '...'
        });
      }
    });
  }

  /**
   * Format phone number to WhatsApp format
   */
  formatPhoneNumber(phone) {
    // Remove any non-digit characters
    const cleaned = phone.replace(/\D/g, '');
    
    // Ensure it has country code
    let formatted = cleaned;
    if (cleaned.length === 10) {
      formatted = '91' + cleaned; // Default to India
    }
    
    // Add WhatsApp suffix
    return formatted + '@c.us';
  }

  /**
   * Validate if phone number is registered on WhatsApp
   */
  async isValidWhatsAppNumber(phone) {
    try {
      if (!this.isReady) {
        throw new Error('WhatsApp client not ready');
      }

      const formattedPhone = this.formatPhoneNumber(phone);
      const isRegistered = await this.client.isRegisteredUser(formattedPhone);
      
      logger.info('Phone validation result:', { phone: formattedPhone, isRegistered });
      return isRegistered;
    } catch (error) {
      logger.error('Error validating phone number:', error);
      return false;
    }
  }

  /**
   * Send WhatsApp message with image
   */
  async sendMessage(phone, imagePath, userName = 'User') {
    try {
      if (!this.isReady) {
        await this.initialize();
      }

      const formattedPhone = this.formatPhoneNumber(phone);
      
      // Validate phone number
      const isValid = await this.isValidWhatsAppNumber(phone);
      if (!isValid) {
        throw new Error('Phone number is not registered on WhatsApp');
      }

      // Check if image file exists
      if (!(await fs.pathExists(imagePath))) {
        throw new Error('Image file not found');
      }

      logger.info('Sending WhatsApp message', { 
        phone: formattedPhone, 
        imagePath, 
        userName 
      });

      // Create media message
      const media = MessageMedia.fromFilePath(imagePath);
      
      // Create caption message
      const caption = this.createMessageCaption(userName);
      
      // Send the message
      const message = await this.client.sendMessage(formattedPhone, media, {
        caption: caption
      });

      logger.info('WhatsApp message sent successfully', { 
        phone: formattedPhone,
        messageId: message.id._serialized 
      });

      return {
        success: true,
        messageId: message.id._serialized,
        phone: formattedPhone
      };

    } catch (error) {
      logger.error('Error sending WhatsApp message:', error);
      
      return {
        success: false,
        error: error.message,
        phone: this.formatPhoneNumber(phone)
      };
    }
  }

  /**
   * Create a personalized message caption
   */
  createMessageCaption(userName) {
    const greetings = [
      `Good Morning ${userName}! 🌅`,
      `Rise and shine, ${userName}! ☀️`,
      `Hello ${userName}! Have a wonderful day! 🌻`,
      `Good Morning ${userName}! Wishing you a great day ahead! 🌈`,
      `Hey ${userName}! Hope you have an amazing day! ⭐`
    ];

    const inspirationalQuotes = [
      "Every morning is a new beginning. Take a deep breath and start again! 💪",
      "Today is full of possibilities. Make the most of it! ✨",
      "Believe in yourself and all that you are! 🌟",
      "A new day means new opportunities. Go get them! 🚀",
      "Start each day with a grateful heart! ❤️"
    ];

    // Select random greeting and quote
    const greeting = greetings[Math.floor(Math.random() * greetings.length)];
    const quote = inspirationalQuotes[Math.floor(Math.random() * inspirationalQuotes.length)];

    return `${greeting}\n\n${quote}\n\n---\nSent with love by Good Morning SaaS 💝`;
  }

  /**
   * Send text-only message
   */
  async sendTextMessage(phone, message) {
    try {
      if (!this.isReady) {
        await this.initialize();
      }

      const formattedPhone = this.formatPhoneNumber(phone);
      
      const result = await this.client.sendMessage(formattedPhone, message);
      
      logger.info('Text message sent successfully', { 
        phone: formattedPhone,
        messageId: result.id._serialized 
      });

      return {
        success: true,
        messageId: result.id._serialized,
        phone: formattedPhone
      };

    } catch (error) {
      logger.error('Error sending text message:', error);
      
      return {
        success: false,
        error: error.message,
        phone: this.formatPhoneNumber(phone)
      };
    }
  }

  /**
   * Get client info
   */
  async getClientInfo() {
    try {
      if (!this.isReady) {
        throw new Error('WhatsApp client not ready');
      }

      const info = this.client.info;
      
      return {
        isReady: this.isReady,
        phoneNumber: info?.wid?.user,
        name: info?.pushname,
        platform: info?.platform
      };
    } catch (error) {
      logger.error('Error getting client info:', error);
      return {
        isReady: this.isReady,
        error: error.message
      };
    }
  }

  /**
   * Logout and destroy client
   */
  async logout() {
    try {
      if (this.client) {
        await this.client.logout();
        await this.client.destroy();
      }
      
      // Clean up session files
      if (await fs.pathExists(this.sessionPath)) {
        await fs.remove(this.sessionPath);
        logger.info('WhatsApp session files cleaned up');
      }
      
      this.isReady = false;
      this.client = null;
      
      logger.info('WhatsApp client logged out successfully');
      
    } catch (error) {
      logger.error('Error during logout:', error);
      throw error;
    }
  }

  /**
   * Check if client is ready
   */
  isClientReady() {
    return this.isReady && this.client;
  }
}

// Create singleton instance
const whatsAppService = new WhatsAppService();

// Export functions
module.exports = {
  /**
   * Initialize WhatsApp service
   */
  initializeWhatsApp: async () => {
    try {
      await whatsAppService.initialize();
      return true;
    } catch (error) {
      logger.error('Failed to initialize WhatsApp service:', error);
      return false;
    }
  },

  /**
   * Send WhatsApp message with image
   */
  sendWhatsAppMessage: async (phone, imagePath, userName = 'User') => {
    return await whatsAppService.sendMessage(phone, imagePath, userName);
  },

  /**
   * Send text-only WhatsApp message
   */
  sendTextMessage: async (phone, message) => {
    return await whatsAppService.sendTextMessage(phone, message);
  },

  /**
   * Check if phone number is valid WhatsApp number
   */
  isValidWhatsAppNumber: async (phone) => {
    return await whatsAppService.isValidWhatsAppNumber(phone);
  },

  /**
   * Get client information
   */
  getClientInfo: async () => {
    return await whatsAppService.getClientInfo();
  },

  /**
   * Logout from WhatsApp
   */
  logout: async () => {
    return await whatsAppService.logout();
  },

  /**
   * Check if client is ready
   */
  isReady: () => {
    return whatsAppService.isClientReady();
  }
}; 