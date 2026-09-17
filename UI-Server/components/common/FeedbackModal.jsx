'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ThumbsUp, ThumbsDown, CheckCircle2, MessageSquare, Star, Settings2 } from 'lucide-react';

const IMPROVEMENT_CATEGORIES = [
  { id: 'design', label: 'UI/UX Design' },
  { id: 'performance', label: 'Loading Speed' },
  { id: 'ai', label: 'AI Quality' },
  { id: 'features', label: 'Feature Variety' },
  { id: 'mobile', label: 'Mobile App' },
  { id: 'bugs', label: 'Bugs/Issues' },
];

const StarIcon = ({ filled, onClick, onMouseEnter, onMouseLeave }) => (
  <Star
    onClick={onClick}
    onMouseEnter={onMouseEnter}
    onMouseLeave={onMouseLeave}
    size={32}
    fill={filled ? "#FBBF24" : "none"}
    stroke={filled ? "#FBBF24" : "currentColor"}
    className={`transition-all duration-200 cursor-pointer ${filled ? 'scale-110 drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]' : 'hover:scale-110 text-gray-400'}`}
  />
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
  const [hoverRating, setHoverRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [sentiment, setSentiment] = useState(null); // 'good' or 'bad'
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [recommend, setRecommend] = useState(false);
  const [improvements, setImprovements] = useState([]);

  const toggleImprovement = (id) => {
    setImprovements(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (rating === 0 && !sentiment && improvements.length === 0) return;

    setIsSubmitting(true);
    
    // Simulate API call delay for better UX
    setTimeout(() => {
      setSubmitted(true);
      setIsSubmitting(false);
    }, 800);

    // We still attempt the actual call in the background if endpoint exists
    try {
      fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL}${process.env.NEXT_PUBLIC_API_FEEDBACK || '/feedback'}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rating, feedback, sentiment, recommend, improvements }),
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
      setSentiment(null);
      setRecommend(false);
      setImprovements([]);
    }, 300);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto p-8 bg-white shadow-2xl rounded-[32px] dark:bg-gray-900 border border-gray-100 dark:border-gray-800"
          >
            <button
              onClick={handleClose}
              className="absolute p-2 text-gray-400 transition-colors top-6 right-6 hover:text-gray-600 dark:hover:text-gray-200"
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
                  className="flex items-center justify-center w-24 h-24 mx-auto mb-8 text-white bg-gradient-to-br from-green-400 to-green-600 rounded-full shadow-xl shadow-green-500/30"
                >
                  <CheckCircle2 size={48} />
                </motion.div>
                <h2 className="mb-4 text-4xl font-black tracking-tight text-gray-900 dark:text-white">You're Awesome!</h2>
                <p className="text-gray-600 dark:text-gray-400 mb-10 text-lg leading-relaxed max-w-[320px] mx-auto">
                  Your feedback helps us build a better Aakaar for everyone. We've received it loud and clear!
                </p>
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={handleClose}
                  className="px-12 py-4 font-bold text-white transition-all bg-gray-900 shadow-xl rounded-2xl dark:bg-white dark:text-gray-900"
                >
                  Back to Creating
                </motion.button>
              </motion.div>
            ) : (
              <div className="space-y-8">
                <div className="text-center space-y-2">
                  <h2 className="text-4xl font-black tracking-tight text-gray-900 dark:text-white">Help Us Grow.</h2>
                  <p className="text-gray-600 dark:text-gray-400 text-lg">Your voice matters. How are we doing?</p>
                </div>

                {/* Sentiment Selection */}
                <div className="flex gap-4 justify-center">
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => setSentiment('bad')}
                    className={`flex flex-col items-center gap-3 p-6 rounded-[24px] transition-all border-2 w-32 ${
                      sentiment === 'bad' 
                        ? 'bg-red-50 border-red-500 text-red-600 dark:bg-red-900/20' 
                        : 'bg-gray-50 border-transparent text-gray-400 hover:bg-gray-100 dark:bg-gray-800 dark:hover:bg-gray-700'
                    }`}
                  >
                    <ThumbsDown size={32} />
                    <span className="font-bold text-sm uppercase tracking-wider">Not Good</span>
                  </motion.button>
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => setSentiment('good')}
                    className={`flex flex-col items-center gap-3 p-6 rounded-[24px] transition-all border-2 w-32 ${
                      sentiment === 'good' 
                        ? 'bg-blue-50 border-blue-500 text-blue-600 dark:bg-blue-900/20' 
                        : 'bg-gray-50 border-transparent text-gray-400 hover:bg-gray-100 dark:bg-gray-800 dark:hover:bg-gray-700'
                    }`}
                  >
                    <ThumbsUp size={32} />
                    <span className="font-bold text-sm uppercase tracking-wider">Great</span>
                  </motion.button>
                </div>

                {/* Star Rating */}
                <div className="space-y-4">
                  <p className="text-center font-bold text-gray-400 uppercase tracking-widest text-xs">Star Rating</p>
                  <div className="flex justify-center gap-3">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <StarIcon
                        key={star}
                        filled={star <= (hoverRating || rating)}
                        onClick={() => setRating(star)}
                        onMouseEnter={() => setHoverRating(star)}
                        onMouseLeave={() => setHoverRating(0)}
                      />
                    ))}
                  </div>
                </div>

                <form onSubmit={handleSubmit} className="space-y-6">
                  {/* Improvements Checkboxes */}
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 px-1 text-gray-400">
                      <Settings2 size={16} />
                      <span className="text-xs font-bold uppercase tracking-widest">What needs work?</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {IMPROVEMENT_CATEGORIES.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => toggleImprovement(cat.id)}
                          className={`flex items-center gap-3 p-4 rounded-2xl border-2 transition-all text-left ${
                            improvements.includes(cat.id)
                              ? 'bg-blue-50 border-blue-500 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300'
                              : 'bg-gray-50 border-transparent text-gray-500 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700'
                          }`}
                        >
                          <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all ${
                            improvements.includes(cat.id)
                              ? 'bg-blue-500 border-blue-500'
                              : 'border-gray-300 dark:border-gray-600'
                          }`}>
                            {improvements.includes(cat.id) && <CheckCircle2 size={14} className="text-white" strokeWidth={3} />}
                          </div>
                          <span className="text-sm font-bold">{cat.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Custom Feedback Space */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 px-1 text-gray-400">
                      <MessageSquare size={16} />
                      <span className="text-xs font-bold uppercase tracking-widest">Share Your Thoughts</span>
                    </div>
                    <div className="relative group">
                      <textarea
                        value={feedback}
                        onChange={(e) => setFeedback(e.target.value)}
                        placeholder="What could we do better? Or what do you love?"
                        className="w-full h-32 p-5 text-gray-900 placeholder-gray-400 bg-gray-50 border-2 border-transparent resize-none rounded-[24px] dark:bg-gray-800 dark:text-white transition-all focus:border-blue-500 focus:bg-white dark:focus:bg-gray-800 outline-none"
                      />
                    </div>
                  </div>

                  {/* Checkbox */}
                  <label className="flex items-center gap-4 p-4 rounded-[20px] bg-gray-50 dark:bg-gray-800 cursor-pointer group transition-colors hover:bg-blue-50 dark:hover:bg-blue-900/10 border-2 border-transparent hover:border-blue-100 dark:hover:border-blue-900/20">
                    <div className="relative flex items-center justify-center">
                      <input
                        type="checkbox"
                        checked={recommend}
                        onChange={(e) => setRecommend(e.target.checked)}
                        className="peer h-6 w-6 cursor-pointer appearance-none rounded-lg border-2 border-gray-300 transition-all checked:border-blue-500 checked:bg-blue-500 dark:border-gray-600"
                      />
                      <CheckCircle2 
                        className="absolute h-4 w-4 text-white opacity-0 transition-opacity peer-checked:opacity-100 pointer-events-none" 
                        strokeWidth={3}
                      />
                    </div>
                    <span className="text-sm font-bold text-gray-600 dark:text-gray-300 group-hover:text-blue-600 transition-colors">
                      I would recommend Aakaar to my friends!
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={(rating === 0 && !sentiment && improvements.length === 0) || isSubmitting}
                    className="w-full py-5 bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white font-black text-lg rounded-[24px] shadow-xl shadow-blue-500/20 hover:shadow-2xl hover:shadow-blue-500/30 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100 tracking-tight"
                  >
                    {isSubmitting ? (
                      <div className="flex items-center justify-center gap-3">
                        <div className="w-6 h-6 border-3 rounded-full animate-spin border-white/30 border-t-white" />
                        <span>Sending Love...</span>
                      </div>
                    ) : (
                      'Send Feedback'
                    )}
                  </button>
                </form>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}