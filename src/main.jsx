import { render } from 'preact';
import { App } from './app.jsx';
import { cleanVersionParam } from './lib/update.js';
import { registerServiceWorker } from './lib/pwa.js';
import './styles.css';

cleanVersionParam();
registerServiceWorker();

render(<App />, document.getElementById('app'));
