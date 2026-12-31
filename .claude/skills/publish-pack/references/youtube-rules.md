# YouTube's rules

Read on **2026-12-31** from YouTube's own pages. The numbers are in `LIMIT` in `scripts/rules.mjs`.

| Rule | Source |
|---|---|
| Title: up to 100 characters. Description: up to 5,000. Neither may have `<` or `>` | [Upload videos](https://support.google.com/youtube/answer/57407), [videos resource](https://developers.google.com/youtube/v3/docs/videos) |
| Tags: 500 characters together. A tag with a space counts two more, each separator one. Tags over 100 characters, tags of one Latin letter and repeated tags are dropped without a message | [videos resource](https://developers.google.com/youtube/v3/docs/videos) |
| Tags play a minimal role; many tags in the description count as spam | [Add tags](https://support.google.com/youtube/answer/146402) |
| Hashtags: up to three are shown at the title. Above 60, all are ignored. No spaces | [Hashtags](https://support.google.com/youtube/answer/6390658) |
| Chapters: the first at 00:00, at least three, times going up, each at least 10 seconds. Not shown with an active strike; the channel may need "Advanced features" | [Video chapters](https://support.google.com/youtube/answer/9884579) |
| Thumbnail: JPG or PNG, up to 50 MB; 3840×2160 recommended for videos (at least 640 wide) and 2160×3840 for Shorts (at least 640 high); 16:9 and 9:16. The account must be verified | [Thumbnails](https://support.google.com/youtube/answer/72431) |
| Short: square or upright, up to three minutes | [Three-minute Shorts](https://support.google.com/youtube/answer/15424877) |
| Made for kids: weigh the subject, the intended viewers, characters, language, activities, songs and stories. Children as one of several audiences counts too. "Family friendly" alone does not | [Made for kids](https://support.google.com/youtube/answer/9528076) |
| With "made for kids": no comments, notifications, end screens, cards or personalised ads | [Audience](https://support.google.com/youtube/answer/9527654) |
| AI use: say yes when AI content looks real (a real person, place, event or a realistic scene), and for AI music as the main thing. No need for content that is not realistic, for help with script, title or thumbnail, or for a copy of your own voice | [AI use](https://support.google.com/youtube/answer/14328491) |

## Not certain

- Some of YouTube's documents limit the description to 5,000 **bytes**. A Hindi letter has three, so the check warns above 5,000 bytes.
- Older pages allow only 2 MB for a thumbnail. The script stays below that.
- "Up to 60 letters", "two to four words" and "up to 5 hashtags" are advice of this skill, not rules of YouTube.
