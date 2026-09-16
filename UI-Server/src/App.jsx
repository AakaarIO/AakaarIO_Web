import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useState, useEffect } from 'react';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import SignUpPage from './pages/SignUpPage';
import PasswordManagement from './pages/PasswordManagement';
import PromptEntry from './pages/PromptEntry';
import AdminDashboard from './pages/AdminDashboard';
import Editor from './pages/Editor';
import FeedbackModal from './components/common/FeedbackModal';
import './styles/App.css'
import BackendGenerate from './pages/BackendGenerate';

function FeedbackTrigger() {
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);

  useEffect(() => {
    const handleOpenFeedback = () => setIsFeedbackOpen(true);
    window.addEventListener('open-feedback', handleOpenFeedback);
    return () => window.removeEventListener('open-feedback', handleOpenFeedback);
  }, []);

  return (
    <>
      <motion.button
        onClick={() => setIsFeedbackOpen(true)}
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.9 }}
        className="fixed bottom-8 right-8 z-[9999] p-4 bg-blue-600 text-white rounded-full shadow-2xl hover:bg-blue-700 transition-colors flex items-center gap-2 group"
      >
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
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
        </svg>
        <span className="overflow-hidden font-medium transition-all duration-300 max-w-0 group-hover:max-w-xs">
          Feedback
        </span>
      </motion.button>

      <FeedbackModal 
        isOpen={isFeedbackOpen} 
        onClose={() => setIsFeedbackOpen(false)} 
      />
    </>
  );
}

function AnimatedRoutes() {
  const location = useLocation();
  
  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignUpPage />} />
        <Route path="/forgot-password" element={<PasswordManagement />} />
        <Route path="/change-password" element={<PasswordManagement />} />
        <Route path="/prompt-entry" element={<PromptEntry />} />
        <Route path="/admin/dashboard" element={<AdminDashboard />} />
        <Route path="/editor" element={<Editor />} />
        <Route path="/backend-generate" element={<BackendGenerate />} />
      </Routes>
    </AnimatePresence>
  );
}

function App() {
  return (
    <Router>
      <AnimatedRoutes />
      <FeedbackTrigger />
    </Router>
  );
}

export default App;
