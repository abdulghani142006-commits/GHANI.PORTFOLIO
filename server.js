import http from 'node:http';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const ADMIN_PIN = process.env.ADMIN_PIN || 'ghani2026';

const DATA_DIR = path.join(__dirname, 'data');
const PROJECTS_FILE = path.join(DATA_DIR, 'projects.json');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DIST_DIR = path.join(__dirname, 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.ico': 'image/x-icon'
};

async function ensureStorage() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  if (!existsSync(PROJECTS_FILE)) {
    await fs.writeFile(PROJECTS_FILE, '[]', 'utf8');
  }
}

async function readProjects() {
  await ensureStorage();
  try {
    const raw = await fs.readFile(PROJECTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeProjects(projects) {
  await ensureStorage();
  await fs.writeFile(PROJECTS_FILE, JSON.stringify(projects, null, 2), 'utf8');
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function parseBody(req, maxBytes = 6 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large (max 6MB)'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

async function saveUploadedImage(dataUrl) {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl || '');
  if (!match) return null;
  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  const filename = `project-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  await ensureStorage();
  await fs.writeFile(path.join(UPLOADS_DIR, filename), buffer);
  return `/uploads/${filename}`;
}

async function serveStatic(res, filePath) {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) return false;
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream'
    });
    const content = await fs.readFile(filePath);
    res.end(content);
    return true;
  } catch {
    return false;
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  // CORS headers for flexibility
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-pin');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // API: GET /api/projects — visible to everyone
  if (pathname === '/api/projects' && req.method === 'GET') {
    const projects = await readProjects();
    sendJson(res, 200, { projects });
    return;
  }

  // API: POST /api/projects — upload a new project
  if (pathname === '/api/projects' && req.method === 'POST') {
    try {
      const providedPin = req.headers['x-admin-pin'];
      if (ADMIN_PIN && providedPin !== ADMIN_PIN) {
        sendJson(res, 401, { error: 'Invalid owner passcode.' });
        return;
      }

      const body = await parseBody(req);
      const title = String(body.title || '').trim();
      const description = String(body.description || '').trim();

      if (!title || description.length < 10) {
        sendJson(res, 400, { error: 'Title and description (min 10 chars) are required.' });
        return;
      }

      let imageUrl = String(body.image || '/images/project-nexus.jpg').trim();
      if (body.imageDataUrl) {
        const savedPath = await saveUploadedImage(body.imageDataUrl);
        if (!savedPath) {
          sendJson(res, 400, { error: 'Unsupported image format. Use PNG, JPG, or WebP.' });
          return;
        }
        imageUrl = savedPath;
      }

      const technologies = Array.isArray(body.technologies)
        ? body.technologies.map((t) => String(t).trim()).filter(Boolean)
        : [];

      const category = ['Full-Stack', 'Creative UI', 'Systems'].includes(body.category)
        ? body.category
        : 'Full-Stack';
      const year = String(body.year || new Date().getFullYear()).trim();

      const newProject = {
        id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        tagline: String(body.tagline || `${category} Application`).trim(),
        category,
        year,
        description,
        technologies: technologies.length > 0 ? technologies : ['React.js', 'Tailwind CSS'],
        image: imageUrl,
        liveUrl: String(body.liveUrl || '').trim(),
        githubUrl: String(body.githubUrl || '').trim(),
        accent: body.accent === 'purple' ? 'purple' : 'emerald',
        isCustom: true,
        highlights: [
          'Published to shared portfolio server',
          'Visible to all visitors opening this portfolio'
        ],
        previewMetrics: [
          { label: 'Category', value: category },
          { label: 'Year', value: year },
          { label: 'Stack', value: `${technologies.length || 2} Tech` }
        ]
      };

      const existing = await readProjects();
      const updated = [newProject, ...existing];
      await writeProjects(updated);
      sendJson(res, 201, { project: newProject });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || 'Unable to save project.' });
    }
    return;
  }

  // API: DELETE /api/projects/:id
  if (pathname.startsWith('/api/projects/') && req.method === 'DELETE') {
    const providedPin = req.headers['x-admin-pin'];
    if (ADMIN_PIN && providedPin !== ADMIN_PIN) {
      sendJson(res, 401, { error: 'Invalid owner passcode.' });
      return;
    }

    const id = decodeURIComponent(pathname.replace('/api/projects/', ''));
    const existing = await readProjects();
    const target = existing.find((p) => p.id === id);
    if (!target) {
      sendJson(res, 404, { error: 'Project not found.' });
      return;
    }

    const updated = existing.filter((p) => p.id !== id);
    await writeProjects(updated);

    if (target.image && target.image.startsWith('/uploads/')) {
      const imgPath = path.join(UPLOADS_DIR, path.basename(target.image));
      await fs.unlink(imgPath).catch(() => {});
    }

    sendJson(res, 200, { deleted: id });
    return;
  }

  // Serve uploaded project images
  if (pathname.startsWith('/uploads/')) {
    const safeName = path.basename(pathname);
    const served = await serveStatic(res, path.join(UPLOADS_DIR, safeName));
    if (served) return;
  }

  // Serve built production frontend if present
  if (existsSync(DIST_DIR)) {
    const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const candidate = path.join(DIST_DIR, safeRel);
    if (candidate.startsWith(DIST_DIR) && (await serveStatic(res, candidate))) {
      return;
    }
    if (await serveStatic(res, path.join(DIST_DIR, 'index.html'))) {
      return;
    }
  }

  sendJson(res, 404, { error: 'Not found' });
});

ensureStorage().then(() => {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Portfolio API server listening on http://localhost:${PORT}`);
  });
});
