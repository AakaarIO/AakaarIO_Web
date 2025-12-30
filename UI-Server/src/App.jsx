import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import SignUpPage from './pages/SignUpPage';
import PromptEntry from './pages/PromptEntry/PromptEntry';
import './styles/App.css'

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignUpPage />} />
        <Route path="/prompt-entry" element={<PromptEntry />} />
        <Route path="/editor" element={<div className="min-h-screen bg-gray-900 text-white flex items-center justify-center"><p>Editor page coming soon...</p></div>} />
      </Routes>
    </Router>
  );
}

export default App;
