// Utility functions for the application

/**
 * Convert hex color to RGB format
 * @param {string} hex - Hex color code (e.g., '#FF5500')
 * @returns {string} RGB values as comma-separated string (e.g., '255, 85, 0')
 */
export const hexToRgb = (hex) => {
    let result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}` : '255, 140, 0';
};

/**
 * Promise-based delay/sleep function
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise} Promise that resolves after specified time
 */
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));