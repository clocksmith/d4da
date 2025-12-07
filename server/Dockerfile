# D4DA Signaling Server
# Build: docker build -t d4da-signaling ./server
# Run: docker run -p 8080:8080 -p 8081:8081 d4da-signaling

FROM node:20-alpine

WORKDIR /app

# Install tsx for TypeScript execution
RUN npm install -g tsx

# Copy package files
COPY package*.json ./

# Install dependencies (ws only)
RUN npm install ws

# Copy server code
COPY server/signaling.ts ./signaling.ts

# Environment
ENV SIGNALING_PORT=8080
ENV HTTP_PORT=8081
ENV ALLOWED_ORIGINS=*

# Expose ports
EXPOSE 8080 8081

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:8081/health || exit 1

# Run server
CMD ["tsx", "signaling.ts"]
