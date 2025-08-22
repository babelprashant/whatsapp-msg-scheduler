const { createCanvas, loadImage } = require('canvas');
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
  defaultMeta: { service: 'image-service' },
  transports: [
    new winston.transports.Console({
      format: winston.format.simple()
    })
  ],
});

class ImageService {
  constructor() {
    this.templatesPath = path.join(__dirname, '../../templates');
    this.outputPath = path.join(__dirname, '../../output');
    this.defaultTemplate = this.createDefaultTemplate();
  }

  /**
   * Creates a default template if no templates are available
   */
  createDefaultTemplate() {
    return {
      width: 800,
      height: 600,
      backgroundColor: '#FF6B6B',
      gradientColors: ['#4ECDC4', '#45B7D1'],
      textColor: '#FFFFFF',
      textSize: 48,
      shadowColor: 'rgba(0,0,0,0.3)'
    };
  }

  /**
   * Get all available template files
   */
  async getTemplateFiles() {
    try {
      await fs.ensureDir(this.templatesPath);
      const files = await fs.readdir(this.templatesPath);
      const imageFiles = files.filter(file => 
        /\.(jpg|jpeg|png|gif|webp)$/i.test(file)
      );
      
      logger.info(`Found ${imageFiles.length} template files`);
      return imageFiles;
    } catch (error) {
      logger.error('Error reading template directory:', error);
      return [];
    }
  }

  /**
   * Select a random template from available templates
   */
  async selectRandomTemplate() {
    const templateFiles = await this.getTemplateFiles();
    
    if (templateFiles.length === 0) {
      logger.warn('No template files found, using default template');
      return null;
    }

    const randomIndex = Math.floor(Math.random() * templateFiles.length);
    const selectedTemplate = templateFiles[randomIndex];
    const templatePath = path.join(this.templatesPath, selectedTemplate);
    
    logger.info(`Selected template: ${selectedTemplate}`);
    return templatePath;
  }

  /**
   * Create a default Good Morning template programmatically
   */
  async createDefaultGoodMorningTemplate(canvas, ctx, userName) {
    const template = this.defaultTemplate;
    
    // Create gradient background
    const gradient = ctx.createLinearGradient(0, 0, template.width, template.height);
    gradient.addColorStop(0, template.gradientColors[0]);
    gradient.addColorStop(1, template.gradientColors[1]);
    
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, template.width, template.height);
    
    // Add decorative elements
    this.addDecorations(ctx, template);
    
    // Add main text
    ctx.fillStyle = template.textColor;
    ctx.font = `bold ${template.textSize}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    
    // Add text shadow
    ctx.shadowColor = template.shadowColor;
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 3;
    
    // Main greeting text
    const y = template.height * 0.3;
    ctx.fillText('Good Morning!', template.width / 2, y);
    
    // Add user name if provided
    if (userName && userName.trim() !== 'User') {
      ctx.font = `${Math.floor(template.textSize * 0.7)}px Arial, sans-serif`;
      ctx.fillText(`Have a wonderful day, ${userName}!`, template.width / 2, y + 80);
    }
    
    // Reset shadow
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    
    logger.info('Created default Good Morning template');
  }

  /**
   * Add decorative elements to the template
   */
  addDecorations(ctx, template) {
    // Add some decorative circles
    const circles = [
      { x: 100, y: 100, radius: 50, opacity: 0.2 },
      { x: template.width - 80, y: 120, radius: 30, opacity: 0.15 },
      { x: 150, y: template.height - 100, radius: 40, opacity: 0.18 },
      { x: template.width - 120, y: template.height - 80, radius: 35, opacity: 0.2 }
    ];

    circles.forEach(circle => {
      ctx.save();
      ctx.globalAlpha = circle.opacity;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(circle.x, circle.y, circle.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Add some stars
    const stars = [
      { x: 200, y: 150 },
      { x: template.width - 200, y: 200 },
      { x: 180, y: template.height - 200 },
      { x: template.width - 180, y: template.height - 180 }
    ];

    stars.forEach(star => {
      this.drawStar(ctx, star.x, star.y, 5, 15, 7, '#FFFFFF', 0.3);
    });
  }

  /**
   * Draw a star shape
   */
  drawStar(ctx, cx, cy, spikes, outerRadius, innerRadius, color, opacity) {
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.fillStyle = color;
    ctx.beginPath();
    
    let rot = Math.PI / 2 * 3;
    let x = cx;
    let y = cy;
    const step = Math.PI / spikes;
    
    ctx.moveTo(cx, cy - outerRadius);
    
    for (let i = 0; i < spikes; i++) {
      x = cx + Math.cos(rot) * outerRadius;
      y = cy + Math.sin(rot) * outerRadius;
      ctx.lineTo(x, y);
      rot += step;
      
      x = cx + Math.cos(rot) * innerRadius;
      y = cy + Math.sin(rot) * innerRadius;
      ctx.lineTo(x, y);
      rot += step;
    }
    
    ctx.lineTo(cx, cy - outerRadius);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /**
   * Resize and crop image to make it square
   */
  resizeImageToSquare(canvas, ctx, targetSize = 100) {
    // Create a new canvas for the circular crop
    const squareCanvas = createCanvas(targetSize, targetSize);
    const squareCtx = squareCanvas.getContext('2d');
    
    // Create circular clipping path
    squareCtx.beginPath();
    squareCtx.arc(targetSize / 2, targetSize / 2, targetSize / 2, 0, Math.PI * 2);
    squareCtx.closePath();
    squareCtx.clip();
    
    // Draw the image to fit the circular area
    squareCtx.drawImage(canvas, 0, 0, targetSize, targetSize);
    
    return squareCanvas;
  }

  /**
   * Main function to generate the Good Morning image
   */
  async generateImage(userPhotoPath, userName = 'User') {
    try {
      logger.info('Starting image generation', { userPhotoPath, userName });
      
      // Ensure output directory exists
      await fs.ensureDir(this.outputPath);
      
      // Select template
      const templatePath = await this.selectRandomTemplate();
      
      let canvas, ctx;
      
      if (templatePath && await fs.pathExists(templatePath)) {
        // Load existing template
        logger.info('Loading template from file:', templatePath);
        const templateImage = await loadImage(templatePath);
        canvas = createCanvas(templateImage.width, templateImage.height);
        ctx = canvas.getContext('2d');
        ctx.drawImage(templateImage, 0, 0);
      } else {
        // Create default template
        logger.info('Creating default template');
        canvas = createCanvas(this.defaultTemplate.width, this.defaultTemplate.height);
        ctx = canvas.getContext('2d');
        await this.createDefaultGoodMorningTemplate(canvas, ctx, userName);
      }
      
      // Load and process user photo
      if (await fs.pathExists(userPhotoPath)) {
        logger.info('Loading user photo:', userPhotoPath);
        
        try {
          const userImage = await loadImage(userPhotoPath);
          
          // Create a square version of the user photo
          const photoCanvas = createCanvas(userImage.width, userImage.height);
          const photoCtx = photoCanvas.getContext('2d');
          photoCtx.drawImage(userImage, 0, 0);
          
          // Resize to 100x100 and make it circular
          const resizedPhoto = this.resizeImageToSquare(photoCanvas, photoCtx, 100);
          
          // Position the photo at bottom-left corner with some margin
          const photoX = 30;
          const photoY = canvas.height - 130;
          
          // Add a white border around the photo
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(photoX + 50, photoY + 50, 55, 0, Math.PI * 2);
          ctx.fill();
          
          // Draw the circular photo
          ctx.drawImage(resizedPhoto, photoX, photoY, 100, 100);
          
          logger.info('User photo overlaid successfully');
          
        } catch (photoError) {
          logger.error('Error processing user photo:', photoError);
          // Continue without photo if there's an error
        }
      } else {
        logger.warn('User photo not found:', userPhotoPath);
      }
      
      // Generate unique filename
      const timestamp = Date.now();
      const filename = `good-morning-${timestamp}.png`;
      const outputFilePath = path.join(this.outputPath, filename);
      
      // Save the final image
      const buffer = canvas.toBuffer('image/png');
      await fs.writeFile(outputFilePath, buffer);
      
      logger.info('Image generated successfully:', outputFilePath);
      return outputFilePath;
      
    } catch (error) {
      logger.error('Error generating image:', error);
      throw new Error(`Failed to generate image: ${error.message}`);
    }
  }

  /**
   * Clean up old generated images (keep only last 100)
   */
  async cleanupOldImages() {
    try {
      const files = await fs.readdir(this.outputPath);
      const imageFiles = files.filter(file => 
        /^good-morning-\d+\.png$/.test(file)
      );
      
      if (imageFiles.length > 100) {
        // Sort by timestamp (newest first)
        imageFiles.sort((a, b) => {
          const timestampA = parseInt(a.match(/\d+/)[0]);
          const timestampB = parseInt(b.match(/\d+/)[0]);
          return timestampB - timestampA;
        });
        
        // Remove older files
        const filesToDelete = imageFiles.slice(100);
        
        for (const file of filesToDelete) {
          const filePath = path.join(this.outputPath, file);
          await fs.remove(filePath);
          logger.info('Deleted old image:', file);
        }
        
        logger.info(`Cleaned up ${filesToDelete.length} old images`);
      }
    } catch (error) {
      logger.error('Error cleaning up old images:', error);
    }
  }
}

// Create singleton instance
const imageService = new ImageService();

// Export the main function
module.exports = {
  generateImage: async (userPhotoPath, userName) => {
    const result = await imageService.generateImage(userPhotoPath, userName);
    
    // Clean up old images periodically
    if (Math.random() < 0.1) { // 10% chance to run cleanup
      imageService.cleanupOldImages().catch(error => {
        logger.error('Cleanup error:', error);
      });
    }
    
    return result;
  },
  
  // Export other methods for testing/utility
  getTemplateFiles: () => imageService.getTemplateFiles(),
  cleanupOldImages: () => imageService.cleanupOldImages()
}; 