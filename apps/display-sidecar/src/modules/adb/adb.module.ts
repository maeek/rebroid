import { Module } from "@nestjs/common";
import { AdbController } from "./adb.controller";
import { AdbService } from "./adb.service";
import { AdbCommandRunner } from "./adb-command-runner";
import { AdbTextService } from "./adb-text.service";
import { DeviceClipboard } from "./device-clipboard";

@Module({
  controllers: [AdbController],
  providers: [AdbCommandRunner, AdbService, AdbTextService, DeviceClipboard],
  exports: [AdbService, DeviceClipboard],
})
export class AdbModule {}
