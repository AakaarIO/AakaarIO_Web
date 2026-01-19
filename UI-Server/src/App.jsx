import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import SignUpPage from './pages/SignUpPage';
import PasswordManagement from './pages/PasswordManagement';
import PromptEntry from './pages/PromptEntry/PromptEntry';
import AdminDashboard from './pages/AdminDashboard';
import './styles/App.css'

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
        <Route path="/editor" element={<div className="flex justify-center items-center min-h-screen text-white bg-gray-900"><p>Editor page coming soon...</p></div>} />
      </Routes>
    </AnimatePresence>
  );
}

function App() {
  return (
    <Router>
      <AnimatedRoutes />
    </Router>
  );
}

export default App;
