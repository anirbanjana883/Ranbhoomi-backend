import './env.js';
import { Redis } from '@upstash/redis';

const redisClient = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL, 
  token: process.env.UPSTASH_REDIS_REST_TOKEN, 
});

console.log("Upstash Redis (HTTP) Initialized for Cache/State");

export default redisClient;
