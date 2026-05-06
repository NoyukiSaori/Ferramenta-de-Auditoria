use llama_cpp_2::llama_backend::LlamaBackend;
use llama_cpp_2::context::params::LlamaContextParams;
use llama_cpp_2::model::params::LlamaModelParams;
use llama_cpp_2::model::LlamaModel;
use llama_cpp_2::sampling::LlamaSampler;
use std::num::NonZeroU32;
use std::path::Path;
use std::sync::Mutex;

pub struct AiState {
    pub backend: LlamaBackend,
    pub model: Mutex<Option<LlamaModel>>,
}

impl AiState {
    pub fn new() -> Result<Self, String> {
        let backend = match LlamaBackend::init() {
            Ok(b) => b,
            Err(_) => return Err("Failed to init LlamaBackend".to_string()),
        };
        Ok(Self {
            backend,
            model: Mutex::new(None),
        })
    }

    pub fn load_model(&self, model_path: &str) -> Result<(), String> {
        let mut model_lock = self
            .model
            .lock()
            .map_err(|_| "Failed to lock model mutex".to_string())?;
        if model_lock.is_some() {
            return Ok(()); // Model already loaded
        }

        let path = Path::new(model_path);
        if !path.exists() {
            return Err(format!("Model file not found at: {}", model_path));
        }

        let model_params = LlamaModelParams::default();
        let model = LlamaModel::load_from_file(&self.backend, path, &model_params)
            .map_err(|e| e.to_string())?;

        *model_lock = Some(model);
        Ok(())
    }

    pub fn generate_response(&self, prompt: &str) -> Result<String, String> {
        let model_lock = self
            .model
            .lock()
            .map_err(|_| "Failed to lock model".to_string())?;
        let model = model_lock
            .as_ref()
            .ok_or("Model not loaded. Call load_model first.")?;

        let ctx_params = LlamaContextParams::default().with_n_ctx(NonZeroU32::new(2048));
        let mut ctx = model
            .new_context(&self.backend, ctx_params)
            .map_err(|e| e.to_string())?;

        // Simple tokenization (assuming model has a vocab)
        let tokens = model
            .str_to_token(prompt, llama_cpp_2::model::AddBos::Always)
            .map_err(|e| e.to_string())?;

        let mut batch = llama_cpp_2::llama_batch::LlamaBatch::new(2048, 1);
        let last_index = tokens.len() - 1;
        for (i, token) in tokens.into_iter().enumerate() {
            let is_last = i == last_index;
            batch
                .add(token, i as i32, &[0], is_last)
                .map_err(|e| e.to_string())?;
        }

        ctx.decode(&mut batch).map_err(|e| e.to_string())?;

        let mut result = String::new();
        let mut n_cur = batch.n_tokens();

        // Greedy sampler — samples the most likely token at each step
        let mut sampler = LlamaSampler::greedy();

        // Stateful UTF-8 decoder required by token_to_piece
        let mut decoder = encoding_rs::UTF_8.new_decoder();

        let max_tokens = 500;

        for _ in 0..max_tokens {
            // sample() internally reads from the last logit row and accepts the token
            let new_token_id = sampler.sample(&ctx, batch.n_tokens() - 1);

            if new_token_id == model.token_eos() {
                break;
            }

            // Use the non-deprecated token_to_piece with the stateful decoder
            let token_str = model
                .token_to_piece(new_token_id, &mut decoder, false, None)
                .unwrap_or_default();
            result.push_str(&token_str);

            batch.clear();
            batch
                .add(new_token_id, n_cur, &[0], true)
                .map_err(|e| e.to_string())?;
            n_cur += 1;

            ctx.decode(&mut batch).map_err(|e| e.to_string())?;
        }

        Ok(result)
    }
}
