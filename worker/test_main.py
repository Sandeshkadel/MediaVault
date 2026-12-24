import io
import json
import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException

import main


COBALT_REDIRECT = {
    "id": "cobalt-test",
    "title": "Example Cobalt video",
    "uploader": "Resolved by Cobalt",
    "duration": None,
    "thumbnail": None,
    "width": None,
    "height": None,
    "webpage_url": "https://www.youtube.com/watch?v=l5CpJHVFqaE",
    "formats": [{
        "format_id": "cobalt-1",
        "ext": "mp4",
        "height": None,
        "width": None,
        "filesize": None,
        "format_note": "Cobalt direct source",
        "has_video": True,
        "has_audio": True,
        "kind": "video",
        "download_url": "https://cdn.example.test/video.mp4",
    }],
    "download_supported": True,
    "delivery_mode": "direct-to-browser",
    "media_stored_on_server": False,
    "analysis_mode": "cobalt-direct-redirect",
}


class YouTubeFallbackTests(unittest.TestCase):
    def test_extracts_video_id_from_watch_url(self):
        self.assertEqual(main.youtube_video_id("https://www.youtube.com/watch?v=ulRCDLAMybI"), "ulRCDLAMybI")

    def test_extracts_video_id_from_short_url(self):
        self.assertEqual(main.youtube_video_id("https://youtu.be/ulRCDLAMybI?si=share"), "ulRCDLAMybI")

    def test_extracts_video_id_from_shorts_url(self):
        self.assertEqual(main.youtube_video_id("https://www.youtube.com/shorts/ulRCDLAMybI"), "ulRCDLAMybI")

    def test_rejects_unrelated_host(self):
        self.assertIsNone(main.youtube_video_id("https://example.com/watch?v=ulRCDLAMybI"))

    def test_detects_youtube_bot_check_message(self):
        self.assertTrue(main.is_youtube_bot_check("Sign in to confirm you're not a bot. This helps protect our community."))

    def test_detects_smart_apostrophe_youtube_bot_check_message(self):
        message = "ERROR: [youtube] l5CpJHVFqaE: Sign in to confirm you’re not a bot. This helps protect our community."
        self.assertTrue(main.is_youtube_bot_check(message))

    def test_detects_other_unicode_apostrophe_variants(self):
        self.assertTrue(main.is_youtube_bot_check("Sign in to confirm youʼre not a bot."))
        self.assertTrue(main.is_youtube_bot_check("Sign in to confirm you’re not a bot."))

    def test_does_not_classify_unrelated_errors_as_bot_check(self):
        self.assertFalse(main.is_youtube_bot_check("Video unavailable in your country"))

    @patch("main.urlopen")
    def test_public_oembed_preview_returns_metadata_without_formats(self, mock_urlopen):
        payload = {
            "title": "Example public video",
            "author_name": "Example creator",
            "thumbnail_url": "https://i.ytimg.com/vi/ulRCDLAMybI/hqdefault.jpg",
        }
        response = io.BytesIO(json.dumps(payload).encode("utf-8"))
        response.status = 200
        mock_urlopen.return_value.__enter__.return_value = response

        result = main.fetch_youtube_oembed_preview("https://www.youtube.com/watch?v=ulRCDLAMybI")

        self.assertIsNotNone(result)
        self.assertEqual(result["title"], "Example public video")
        self.assertEqual(result["uploader"], "Example creator")
        self.assertEqual(result["formats"], [])
        self.assertFalse(result["download_supported"])
        self.assertFalse(result["media_stored_on_server"])
        self.assertEqual(result["analysis_mode"], "youtube-public-oembed-preview")

    @patch("main.fetch_youtube_oembed_preview")
    @patch("main.extract_info")
    def test_api_returns_preview_when_both_download_resolvers_decline(self, mock_extract, mock_preview):
        mock_extract.side_effect = HTTPException(
            status_code=422,
            detail="The source could not provide public media information: ERROR: [youtube] l5CpJHVFqaE: Sign in to confirm you’re not a bot",
        )
        mock_preview.return_value = {
            "id": "l5CpJHVFqaE",
            "title": "Example public video",
            "uploader": "Example creator",
            "duration": None,
            "thumbnail": None,
            "width": None,
            "height": None,
            "webpage_url": "https://www.youtube.com/watch?v=l5CpJHVFqaE",
            "formats": [],
            "download_supported": False,
            "media_stored_on_server": False,
            "analysis_mode": "youtube-public-oembed-preview",
            "download_message": "Preview only. No direct download format is available.",
        }

        with patch("main.fetch_cobalt_direct_media", return_value=None):
            response = main.get_media_info(main.LinkRequest(url="https://www.youtube.com/watch?v=l5CpJHVFqaE"))
        body = json.loads(response.body.decode("utf-8"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(body["title"], "Example public video")
        self.assertFalse(body["download_supported"])
        mock_preview.assert_called_once()


class CobaltResolverTests(unittest.TestCase):
    @patch.dict(os.environ, {"COBALT_API_URL": "http://cobalt.internal:9000/"})
    @patch("main.urlopen")
    def test_cobalt_redirect_returns_direct_browser_format(self, mock_urlopen):
        payload = {
            "status": "redirect",
            "url": "https://cdn.example.test/path/video.mp4?token=temporary",
            "filename": "creator-video.mp4",
        }
        response = io.BytesIO(json.dumps(payload).encode("utf-8"))
        response.status = 200
        mock_urlopen.return_value.__enter__.return_value = response

        result = main.fetch_cobalt_direct_media("https://www.youtube.com/watch?v=l5CpJHVFqaE")

        self.assertIsNotNone(result)
        self.assertEqual(result["analysis_mode"], "cobalt-direct-redirect")
        self.assertTrue(result["download_supported"])
        self.assertFalse(result["media_stored_on_server"])
        self.assertEqual(result["formats"][0]["download_url"], payload["url"])
        self.assertEqual(result["formats"][0]["ext"], "mp4")

    @patch.dict(os.environ, {"COBALT_API_URL": "http://cobalt.internal:9000/"})
    @patch("main.urlopen")
    def test_cobalt_redirect_detects_audio_by_extension(self, mock_urlopen):
        payload = {
            "status": "redirect",
            "url": "https://cdn.example.test/audio/track.mp3?token=temporary",
            "filename": "track.mp3",
        }
        response = io.BytesIO(json.dumps(payload).encode("utf-8"))
        response.status = 200
        mock_urlopen.return_value.__enter__.return_value = response

        result = main.fetch_cobalt_direct_media("https://soundcloud.com/artist/track")

        self.assertIsNotNone(result)
        self.assertEqual(result["formats"][0]["kind"], "audio")
        self.assertEqual(result["formats"][0]["ext"], "mp3")
        self.assertFalse(result["formats"][0]["has_video"])
        self.assertTrue(result["formats"][0]["has_audio"])

    @patch.dict(os.environ, {"COBALT_API_URL": "http://cobalt.internal:9000/"})
    @patch("main.urlopen")
    def test_cobalt_rejects_tunnel_responses_to_preserve_direct_delivery(self, mock_urlopen):
        payload = {
            "status": "tunnel",
            "url": "http://cobalt.internal:9000/tunnel?id=temporary",
            "filename": "creator-video.mp4",
        }
        response = io.BytesIO(json.dumps(payload).encode("utf-8"))
        response.status = 200
        mock_urlopen.return_value.__enter__.return_value = response

        self.assertIsNone(main.fetch_cobalt_direct_media("https://www.youtube.com/watch?v=l5CpJHVFqaE"))

    @patch.dict(os.environ, {"COBALT_API_URL": "http://cobalt.internal:9000/"})
    @patch("main.urlopen")
    def test_cobalt_picker_keeps_video_and_audio_but_skips_photos(self, mock_urlopen):
        payload = {
            "status": "picker",
            "picker": [
                {"type": "photo", "url": "https://cdn.example.test/photo.jpg"},
                {"type": "video", "url": "https://cdn.example.test/clip.mp4"},
            ],
            "audio": "https://cdn.example.test/audio.mp3",
            "audioFilename": "soundtrack.mp3",
        }
        response = io.BytesIO(json.dumps(payload).encode("utf-8"))
        response.status = 200
        mock_urlopen.return_value.__enter__.return_value = response

        result = main.fetch_cobalt_direct_media("https://www.instagram.com/reel/AbCdEfGhIjK/")

        self.assertIsNotNone(result)
        self.assertEqual(len(result["formats"]), 2)
        self.assertEqual({item["kind"] for item in result["formats"]}, {"video", "audio"})
        self.assertTrue(all(item["download_url"].startswith("https://") for item in result["formats"]))

    @patch("main.fetch_cobalt_direct_media", return_value=COBALT_REDIRECT)
    @patch("main.extract_info")
    def test_api_uses_cobalt_when_primary_extractor_is_blocked(self, mock_extract, mock_cobalt):
        mock_extract.side_effect = HTTPException(
            status_code=422,
            detail="ERROR: [youtube] l5CpJHVFqaE: Sign in to confirm you’re not a bot",
        )

        response = main.get_media_info(main.LinkRequest(url="https://www.youtube.com/watch?v=l5CpJHVFqaE"))
        body = json.loads(response.body.decode("utf-8"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(body["analysis_mode"], "cobalt-direct-redirect")
        self.assertTrue(body["download_supported"])
        mock_cobalt.assert_called_once()

    @patch("main.fetch_cobalt_direct_media", return_value=COBALT_REDIRECT)
    @patch("main.extract_info", return_value={"id": "abc123", "title": "No direct format", "formats": []})
    def test_api_uses_cobalt_when_primary_has_no_supported_single_file_format(self, mock_extract, mock_cobalt):
        response = main.get_media_info(main.LinkRequest(url="https://www.instagram.com/reel/AbCdEfGhIjK/"))
        body = json.loads(response.body.decode("utf-8"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(body["analysis_mode"], "cobalt-direct-redirect")
        self.assertTrue(body["download_supported"])
        mock_cobalt.assert_called_once()


if __name__ == "__main__":
    unittest.main()
