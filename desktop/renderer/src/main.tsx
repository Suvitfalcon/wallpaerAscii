import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { WallpaperSurface } from './WallpaperSurface';
import './styles/index.css';

const params = new URLSearchParams(window.location.search);
const root = createRoot(document.getElementById('root')!);

if (params.get('mode') === 'wallpaper') {
  // Wallpaper windows render a single canvas; StrictMode's double mount would start two video sessions.
  root.render(<WallpaperSurface monitorId={params.get('monitor') ?? 'primary'} />);
} else {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
