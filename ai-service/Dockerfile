FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY requirements.txt .
# Install CPU-only PyTorch by default so CPU hosts / Codespaces don't pull multi-GB CUDA/Triton wheels.
# For a GPU host, build with: --build-arg TORCH_INDEX=https://pypi.org/simple
ARG TORCH_INDEX=https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir --index-url "${TORCH_INDEX}" "torch>=2.2,<2.6" \
    && pip install --no-cache-dir -r requirements.txt
COPY app ./app
EXPOSE 8000
# models are downloaded on first request into the hf-cache volume
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
