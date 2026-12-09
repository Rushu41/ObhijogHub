# Text model

`model.bin` (8-bit weights) and `model.json` (settings, thresholds and measured results) were trained by
`tools/train_text_model.py`. Only the weights are shipped; no comment text from the datasets is stored in
this repository.

The model was trained on these datasets, both licensed under Creative Commons Attribution 4.0
International (https://creativecommons.org/licenses/by/4.0/):

- "Bangla Multilabel Cyberbully, Sexual Harrasment, Threat and Spam Detection Dataset", Mendeley Data,
  version 3, doi:10.17632/sz5558wrd4. File `Multilablel Cyberbully Data.csv`, SHA-256
  `86a6ec8b3067df91c750756785b0b7d28533c61ba48a7387654b91e630f86c90`.
- "Code-mixed Chaos: Multi-labeled Banglish & Bangla Corpus for Toxicity analysis", Mendeley Data,
  version 1, doi:10.17632/23dp3t88vk. Files `Bangla.xlsx` (SHA-256
  `0f53d73c55299d6fdc37a133ac26866634ca700df25cac27d8e27e0a1ba9c0fd`) and `Banglish.xlsx` (SHA-256
  `fafc1f1d3dc3f50b01a3004bc68e57ef21c652af8233710eae6245e1fb1da67e`).

Changes: the datasets' labels were mapped to ObhijogHub's types (bully, vulgar, troll and insult →
abusive comments; sexual → sexual harassment; religious, loathe and race → hate speech; threat → threats;
political chaos → abusive, no type; spam-only rows left out), duplicates removed, and the data split
70/15/15 for training, threshold choice and testing.
