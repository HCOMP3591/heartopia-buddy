# piano-transcription.onnx

The note model of **High-resolution Piano Transcription with Pedals by Regressing Onset and Offset Times**
by Qiuqiang Kong, Bochen Li, Xuchen Song, Yuan Wan and Yuxuan Wang (ByteDance), 2020.

- Paper: https://arxiv.org/abs/2010.01815
- Code: https://github.com/bytedance/piano_transcription (Apache-2.0)
- Weights: https://zenodo.org/record/4034264, `CRNN_note_F1=0.9677_pedal_F1=0.9186.pth`
  (md5 22b961b77c1878239fec963362097045), licensed **CC BY 4.0**

Changes: only the note sub-model was exported to ONNX (opset 17), and large weights are stored as float16
and cast back to float32 when the model loads, so all computation stays float32. On a test recording this
gives exactly the same notes as the original PyTorch model. The post-processing in `src/core/transcribePost.js`
is a JavaScript port of the reference `RegressionPostProcessor`.
