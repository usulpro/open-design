import { Route, Routes } from 'react-router';
import HomePage from './pages/HomePage';
import ProjectPage from './pages/ProjectPage';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      {/* Router-based project separation — the id in the URL is the only scoping (no auth, by design). */}
      <Route path="/p/:projectId" element={<ProjectPage />} />
    </Routes>
  );
}
