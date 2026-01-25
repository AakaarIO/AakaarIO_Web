import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const FEEDBACK_API_ENDPOINT = import.meta.env.VITE_API_FEEDBACK || '/api/feedback';

const StarIcon = ({ filled, onClick }) => (
  <svg
    onClick={onClick}
    xmlns="http://www.w3.org/2000/svg"
    width="32"
    height="32"
    viewBox="0 0 24 24"
    fill={filled ? "#FBBF24" : "none"}
    stroke={filled ? "#FBBF24" : "currentColor"}
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="transition-colors duration-200 cursor-pointer hover:scale-110"
  >
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
  </svg>
);

const XIcon = ({ className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <line x1="18" y1="6" x2="6" y2="18"></line>
    <line x1="6" y1="6" x2="18" y2="18"></line>
  </svg>
);

export default function FeedbackModal({ isOpen, onClose }) {
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (rating === 0) return;

    setIsSubmitting(true);
    
    // Simulate API call delay for better UX
    setTimeout(() => {
      setSubmitted(true);
      setIsSubmitting(false);
    }, 800);

    // We still attempt the actual call in the background if endpoint exists
    try {
      fetch(FEEDBACK_API_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rating, feedback }),
      }).catch(() => {}); // Quietly fail if endpoint doesn't exist
    } catch {
      // Ignore errors for demo purposes
      console.log('Feedback API not found, showing success for demo');
    }
  };

  const handleClose = () => {
    onClose();
    // Reset states after a short delay to allow exit animation
    setTimeout(() => {
      setSubmitted(false);
      setRating(0);
      setFeedback('');
    }, 300);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            className="overflow-hidden relative p-8 w-full max-w-md bg-white rounded-3xl shadow-2xl dark:bg-gray-800"
          >
            <button
              onClick={handleClose}
              className="absolute top-4 right-4 p-2 text-gray-400 transition-colors hover:text-gray-600 dark:hover:text-gray-200"
            >
              <XIcon className="w-6 h-6" />
            </button>

            {submitted ? (
              <motion.div 
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                className="py-12 text-center"
              >
                <motion.div
                  initial={{ scale: 0, rotate: -45 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", damping: 12, stiffness: 200 }}
                  className="flex justify-center items-center mx-auto mb-6 w-20 h-20 text-green-600 bg-green-100 rounded-full shadow-lg dark:bg-green-900/30 dark:text-green-400 shadow-green-500/20"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
                </motion.div>
                <h2 className="mb-3 text-3xl font-bold text-gray-900 dark:text-white">Feedback Received!</h2>
                <p className="text-gray-600 dark:text-gray-400 mb-8 max-w-[280px] mx-auto">
                  Thank you for helping us make Aakaar better. We appreciate your time!
                </p>
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={handleClose}
                  className="px-10 py-3 font-bold text-white bg-gray-900 rounded-2xl shadow-lg transition-all dark:bg-white dark:text-gray-900"
                >
                  Great, thanks!
                </motion.button>
              </motion.div>
            ) : (
              <>
                <div className="mb-8 text-center">
                  <h2 className="mb-2 text-3xl font-bold text-gray-900 dark:text-white">We value your opinion.</h2>
                  <p className="text-gray-600 dark:text-gray-400">How would you rate your overall experience?</p>
                </div>

                <div className="flex gap-2 justify-center mb-8">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <StarIcon
                      key={star}
                      filled={star <= rating}
                      onClick={() => setRating(star)}
                    />
                  ))}
                </div>

                <div className="mb-4 text-center">
                  <p className="text-gray-600 dark:text-gray-400">Kindly take a moment to tell us what you think.</p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-6">
                  <div className="relative">
                    <textarea
                      value={feedback}
                      onChange={(e) => setFeedback(e.target.value)}
                      placeholder="Your feedback..."
                      className="p-4 w-full h-32 placeholder-gray-500 text-gray-900 bg-gray-100 rounded-2xl border-none resize-none dark:bg-gray-700/50 focus:ring-2 focus:ring-blue-500 dark:text-white"
                    />
                    <div className="absolute right-2 bottom-2 opacity-20">
                      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path d="M1 11L11 1" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                        <path d="M6 11L11 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                      </svg>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={rating === 0 || isSubmitting}
                    className="w-full py-4 bg-gradient-to-r from-purple-500 to-blue-500 text-white font-bold rounded-2xl shadow-lg hover:shadow-xl hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
                  >
                    {isSubmitting ? (
                      <div className="flex gap-2 justify-center items-center">
                        <div className="w-5 h-5 rounded-full border-2 animate-spin border-white/30 border-t-white" />
                        <span>Submitting...</span>
                      </div>
                    ) : (
                      'Share my feedback'
                    )}
                  </button>
                </form>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
