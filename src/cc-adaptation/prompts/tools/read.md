Read a UTF-8 text file and return line-numbered content.

Use `file_path`, 1-based `offset` and a line `limit`. Byte limits can truncate long lines even at EOF. Follow returned continuation guidance for missing text. Check the current content before preserving it in a rewrite. Verify behavior separately.
Use `read_image` for supported images.
