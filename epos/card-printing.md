# Village Limits card printing

Apply `epos/db/019_cards.sql` to the EPOS staging database before rolling out the card pages. The existing EPOS staging package includes the pages and their dependencies.

1. On the Windows PC with the HID FARGO DTC4500e driver installed, open **Manager → Print gift, loyalty and charity cards**.
2. Enter the existing EPOS manager key, choose the card type and quantity, and select **Register batch**. Save the batch reference to reload those exact cards later.
3. Select the first card and click **Print**. Choose the FARGO queue, CR80 landscape, actual size or 100%, no margins, no headers or footers and one copy. Use white card stock. Verify alignment and scan the sample before printing the remaining cards.
4. On a registered till or iPad, select **Scan Card** in EPOS. A USB keyboard-mode scanner should be configured to send Enter after the code. On iPad, use **Use camera** and allow Safari camera access. The printed code can also be entered manually.

If the printer jams or a print job is interrupted, load the existing batch by reference and select the missing card to reprint. Dispose of any duplicate physical copies bearing the same code.

The QR contains only a random card identifier. EPOS confirms the record and card type online. Registering or scanning a code does not load gift credit, link a loyalty account or redeem a charity voucher. The charity wording is printed and shown at lookup.
