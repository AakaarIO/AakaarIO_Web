import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import SignUpPage from './pages/SignUpPage';
import PromptEntry from './pages/PromptEntry/PromptEntry';
import Editor from './pages/Editor'
import './styles/App.css'
import TwoFA from './pages/TwoFA';
import Landingg from './components/Langingg';

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Landingg />} />
        {/* <Route path="/" element={<LandingPage />} /> */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignUpPage />} />
        <Route path="/prompt-entry" element={<PromptEntry />} />
        <Route path="/editor" element={<Editor />} />
        <Route path="/2fa" element={<TwoFA />} />
      </Routes>
    </Router>
  );
}

export default App;
