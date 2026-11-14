# Container image for the Node.js server (AWS ECS/Fargate, Lightsail containers, or any host).
# Build from the server/ folder after `npm run build:node`:
#   docker build -t velocity-server .
#   docker run -p 8080:8080 velocity-server
FROM node:20-alpine
WORKDIR /app
COPY dist/node-server.cjs ./node-server.cjs
ENV PORT=8080
EXPOSE 8080
USER node
CMD ["node", "node-server.cjs"]
