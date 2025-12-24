import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Landing from './components/LandingPage';
import Login from './components/LoginPage';
import Signup from './components/SignUp';
import PromptEntry from './page/Prompt_Entry';
import './App.css'

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/prompt-entry" element={<PromptEntry />} />
        <Route path="/editor" element={<div className="min-h-screen bg-gray-900 text-white flex items-center justify-center"><p>Editor page coming soon...</p></div>} />
      </Routes>
    </Router>
  );
}

export default App;
