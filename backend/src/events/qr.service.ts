import { Injectable } from "@nestjs/common";
import * as QRCode from "qrcode";

@Injectable()
export class QrService {
  async generateDataUrl(payload: string): Promise<string> {
    return QRCode.toDataURL(payload, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 280,
    });
  }

  async generateBuffer(payload: string): Promise<Buffer> {
    return QRCode.toBuffer(payload, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 280,
    });
  }
}
