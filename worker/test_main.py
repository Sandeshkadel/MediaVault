import io
import json
import unittest
from unittest.mock import patch

from fastapi import HTTPException

import main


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
    def test_api_returns_preview_when_youtube_blocks_extractor(self, mock_extract, mock_preview):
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

        response = main.get_media_info(main.LinkRequest(url="https://www.youtube.com/watch?v=l5CpJHVFqaE"))
        body = json.loads(response.body.decode("utf-8"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(body["title"], "Example public video")
        self.assertFalse(body["download_supported"])
        mock_preview.assert_called_once()


if __name__ == "__main__":
    unittest.main()
