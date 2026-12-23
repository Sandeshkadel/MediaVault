export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ detail: 'Use POST to start a download.' });
  }

  return res.status(503).json({
    detail: 'The MediaVault download worker is not connected to this website yet. Your link can be previewed, but file downloads are unavailable until the Docker worker is deployed and connected.',
    code: 'DOWNLOAD_WORKER_OFFLINE',
  });
}
