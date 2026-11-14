# Deploying the VELOCITY multiplayer server on AWS

The Node.js server (`server/src/node.ts`) runs the same lobby rules as the Cloudflare version. This guide uses only the AWS web console, so you don't need the AWS CLI or Docker.

**Setup:** Elastic Beanstalk runs the server on one small EC2 instance. CloudFront sits in front of it to provide free HTTPS, which browsers need before an `https://` game page can open a `wss://` connection. You don't need a domain name.

**Cost:** the instance is free-tier eligible for 12 months on new accounts (t3.micro / t2.micro, 750 hours a month). After that it's roughly $8–10/month. CloudFront's free tier includes 1 TB/month of data transfer.

## 1. Build the upload bundle

```
cd server
npm install
npm run package:aws
```

This creates `server/dist/velocity-server-aws.zip` (the server, `package.json`, and an nginx override that lets WebSockets through).

## 2. Elastic Beanstalk

1. In the AWS console, open **Elastic Beanstalk** → **Create application**. Pick a region near your players.
2. **Environment tier**: Web server environment. **Application name**: `velocity-server`.
3. **Platform**: Node.js, running Node.js 20 or 22 on Amazon Linux 2023.
4. **Application code**: *Upload your code* → choose `velocity-server-aws.zip`.
5. **Presets**: *Single instance (free tier eligible)*.
6. **Service access**: let the console create the service role. If it asks for an *EC2 instance profile* and none exists, create one in IAM with the `AWSElasticBeanstalkWebTier` policy and name it `aws-elasticbeanstalk-ec2-role`.
7. Skip the optional steps and click **Submit**. Wait until health is **Ok** (about 5 minutes).
8. Copy the environment domain (`velocity-server-env.eba-xxxx.<region>.elasticbeanstalk.com`) and open `http://<that domain>/api/health` in a browser. You should see `{"ok":true,...}`.

## 3. CloudFront (HTTPS + WebSockets)

1. Open **CloudFront** → **Create distribution**.
2. **Origin domain**: paste the Elastic Beanstalk domain. **Protocol**: *HTTP only*, port 80.
3. **Viewer protocol policy**: *Redirect HTTP to HTTPS*. **Allowed HTTP methods**: *GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE*.
4. **Cache policy**: *CachingDisabled*. **Origin request policy**: *AllViewer* (forwards the WebSocket headers).
5. Web Application Firewall: *Do not enable* (optional, it costs extra).
6. Create the distribution and wait for it to deploy (about 5 minutes). Then open `https://dxxxxxxxx.cloudfront.net/api/health`.

## 4. Point the game at it

- **Quick test:** in the game, open Settings → Camera & Controls → **Multiplayer server** and enter `https://dxxxxxxxx.cloudfront.net`.
- **For everyone:** create `.env.production` in the project root with `VITE_MP_URL=https://dxxxxxxxx.cloudfront.net`, run `npm run build`, and upload `dist/` to your web host.

## Updating the server

Run `npm run package:aws` again, then in Elastic Beanstalk choose **Upload and deploy** with the new zip. Lobbies live in memory, so a deploy closes any open lobbies.

## Other AWS options

- **ECS / Fargate / Lightsail containers**: `server/Dockerfile` builds a container image (run `npm run build:node` first). Use an Application Load Balancer or CloudFront for HTTPS.
- **A plain EC2 / Lightsail instance**: copy `server/dist/node-server.cjs` over, run `PORT=8080 node node-server.cjs` under a process manager such as systemd or pm2, and put CloudFront or Caddy in front for HTTPS.

App Runner is not suitable because it doesn't support WebSockets.
