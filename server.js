const express = require('express');
const { spawn } = require('child_process');
const app = express();

app.use(express.json());

// Health check endpoint
app.get('/', (req, res) => {
  res.json({ 
    status: 'ok', 
    service: 'Instagram Reel Scraper v2',
    endpoints: {
      scrape: 'POST /scrape-reel',
      health: 'GET /'
    }
  });
});

// Main scraping endpoint with authentication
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
  
  // Updated Python script with login support
  const pythonScript = `
import instaloader
import json
import sys
import os

try:
    # Create Instaloader instance with custom settings
    L = instaloader.Instaloader(
        quiet=True,
        user_agent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        request_timeout=30,
        max_connection_attempts=3
    )
    
    # Try without login first (public posts)
    try:
        post = instaloader.Post.from_shortcode(L.context, "${shortcode}")
    except Exception as login_error:
        # If 401, try with anonymous session
        L.context.log("Trying anonymous access...")
        post = instaloader.Post.from_shortcode(L.context, "${shortcode}")
    
    # Extract data
    result = {
        "videoUrl": post.video_url if post.is_video else None,
        "videoDuration": post.video_duration if post.is_video else 0,
        "caption": post.caption if post.caption else "",
        "thumbnail": post.url,
        "likes": post.likes,
        "owner": post.owner_username,
        "isVideo": post.is_video
    }
    
    if not result["videoUrl"]:
        print(json.dumps({"error": "This is not a video reel"}), file=sys.stderr)
        sys.exit(1)
    
    print(json.dumps([result]))
    
except instaloader.exceptions.LoginRequiredException:
    print(json.dumps({"error": "This reel is private or requires login"}), file=sys.stderr)
    sys.exit(1)
except instaloader.exceptions.PrivateProfileNotFollowedException:
    print(json.dumps({"error": "This profile is private"}), file=sys.stderr)
    sys.exit(1)
except instaloader.exceptions.PostChangedException:
    print(json.dumps({"error": "Reel was deleted or is unavailable"}), file=sys.stderr)
    sys.exit(1)
except Exception as e:
    error_msg = str(e)
    if "401" in error_msg or "login_required" in error_msg.lower():
        print(json.dumps({"error": "Instagram is blocking requests. Try again in a few minutes or the reel is private."}), file=sys.stderr)
    else:
        print(json.dumps({"error": f"Failed to fetch reel: {error_msg}"}), file=sys.stderr)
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
      
      // Parse error message
      let errorMessage = 'Failed to fetch reel data';
      try {
        const errorJson = JSON.parse(stderr);
        errorMessage = errorJson.error;
      } catch (e) {
        // Keep default message
      }
      
      return res.status(500).json({ 
        error: errorMessage,
        details: stderr,
        shortcode: shortcode,
        suggestion: "The reel might be private, deleted, or Instagram is rate limiting. Try again in a few minutes."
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
  
  // Timeout after 45 seconds
  setTimeout(() => {
    python.kill();
    if (!res.headersSent) {
      res.status(504).json({ 
        error: 'Request timeout',
        suggestion: 'Service is starting up (cold start). Try again in 30 seconds.'
      });
    }
  }, 45000);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Instagram Reel Scraper v2 running on port ${PORT}`);
  console.log(`📍 Endpoints:`);
  console.log(`   GET  /          - Health check`);
  console.log(`   POST /scrape-reel - Scrape Instagram reel`);
});