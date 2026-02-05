import { Module, Global } from '@nestjs/common';
import { IpSecurityService } from './ip-security.service';
import { RedisModule } from '../redis/redis.module';

@Global()
@Module({
  imports: [RedisModule],
  providers: [IpSecurityService],
  exports: [IpSecurityService],
})
export class SecurityModule {}
