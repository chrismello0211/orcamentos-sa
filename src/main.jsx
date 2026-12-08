import { render } from 'preact';
import { App } from './app.jsx';
import { cleanVersionParam } from './lib/update.js';
import './styles.css';

cleanVersionParam();

render(<App />, document.getElementById('app'));
