const express = require('express');
const { spawn } = require('child_process');
const app = express();

app.use(express.json());

// Health check endpoint
app.get('/', (req, res) => {
  res.json({ 
    status: 'ok', 
    service: 'Instagram Reel Scraper',
    endpoints: {
      scrape: 'POST /scrape-reel',
      health: 'GET /'
    }
  });
});

// Main scraping endpoint
app.post('/scrape-reel', async (req, res) => {
  const { reel_url } = req.body;
  
  if (!reel_url) {
    return res.status(400).json({ error: 'reel_url is required' });
  }
  
  // Extract shortcode from URL
  let shortcode;
  try {
    const urlParts = reel_url.split('/').filter(x => x);
    shortcode = urlParts[urlParts.length - 1].split('?')[0];
  } catch (error) {
    return res.status(400).json({ error: 'Invalid Instagram URL' });
  }
  
  // Python script to use Instaloader
  const pythonScript = `
import instaloader
import json
import sys

try:
    L = instaloader.Instaloader()
    post = instaloader.Post.from_shortcode(L.context, "${shortcode}")
    
    result = {
        "videoUrl": post.video_url,
        "videoDuration": post.video_duration,
        "caption": post.caption if post.caption else "",
        "thumbnail": post.url,
        "likes": post.likes,
        "owner": post.owner_username
    }
    
    print(json.dumps([result]))
except Exception as e:
    print(json.dumps({"error": str(e)}), file=sys.stderr)
    sys.exit(1)
`;

  // Execute Python script
  const python = spawn('python3', ['-c', pythonScript]);
  
  let stdout = '';
  let stderr = '';
  
  python.stdout.on('data', (data) => {
    stdout += data.toString();
  });
  
  python.stderr.on('data', (data) => {
    stderr += data.toString();
  });
  
  python.on('close', (code) => {
    if (code !== 0) {
      console.error('Python error:', stderr);
      return res.status(500).json({ 
        error: 'Failed to fetch reel data',
        details: stderr,
        shortcode: shortcode
      });
    }
    
    try {
      const result = JSON.parse(stdout);
      res.json(result);
    } catch (error) {
      res.status(500).json({ 
        error: 'Failed to parse response',
        raw: stdout
      });
    }
  });
  
  // Timeout after 30 seconds
  setTimeout(() => {
    python.kill();
    if (!res.headersSent) {
      res.status(504).json({ error: 'Request timeout' });
    }
  }, 30000);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Instagram Reel Scraper running on port ${PORT}`);
  console.log(`📍 Endpoints:`);
  console.log(`   GET  /          - Health check`);
  console.log(`   POST /scrape-reel - Scrape Instagram reel`);
});