module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method === 'GET') {
    return res.status(200).json({ ok: true, message: 'TikFlow Backend API is running!' });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
  if (!clientKey || !clientSecret) {
    return res.status(500).json({ error: 'Thiếu biến môi trường TIKTOK_CLIENT_KEY hoặc TIKTOK_CLIENT_SECRET trên Vercel.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const { action, code, redirectUri, accessToken } = body;

    let token = accessToken;
    let tokenPayload = null;

    if (action === 'exchange') {
      if (!code || !redirectUri) {
        return res.status(400).json({ error: 'Thiếu code hoặc redirectUri.' });
      }
      const params = new URLSearchParams({
        client_key: clientKey,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri
      });
      const tokRes = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString()
      });
      tokenPayload = await tokRes.json();
      if (!tokRes.ok || tokenPayload.error || !tokenPayload.access_token) {
        return res.status(400).json({ error: tokenPayload.error_description || tokenPayload.error || 'Đổi token thất bại', detail: tokenPayload });
      }
      token = tokenPayload.access_token;
    }

    if (!token) {
      return res.status(400).json({ error: 'Thiếu accessToken.' });
    }

    // 1. Lấy thông tin hồ sơ + follower/likes thật (user.info.basic + user.info.stats)
    const userFields = 'open_id,union_id,avatar_url,display_name,username,follower_count,following_count,likes_count,video_count';
    const userRes = await fetch(`https://open.tiktokapis.com/v2/user/info/?fields=${encodeURIComponent(userFields)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` }
    });
    const userJson = await userRes.json();

    // 2. Lấy danh sách video đã đăng trên kênh (video.list)
    const videoFields = 'id,title,video_description,create_time,cover_image_url,share_url,duration,like_count,comment_count,share_count,view_count';
    const vidRes = await fetch(`https://open.tiktokapis.com/v2/video/list/?fields=${encodeURIComponent(videoFields)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ max_count: 20 })
    });
    const vidJson = await vidRes.json();

    return res.status(200).json({
      ok: true,
      accessToken: token,
      refreshToken: tokenPayload ? tokenPayload.refresh_token : undefined,
      expiresIn: tokenPayload ? tokenPayload.expires_in : undefined,
      user: userJson && userJson.data ? userJson.data.user : null,
      videos: vidJson && vidJson.data ? (vidJson.data.videos || []) : [],
      warnings: {
        userError: userJson && userJson.error && userJson.error.code !== 'ok' ? userJson.error : null,
        videoError: vidJson && vidJson.error && vidJson.error.code !== 'ok' ? vidJson.error : null
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Lỗi máy chủ nội bộ' });
  }
};

