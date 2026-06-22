import { Injectable } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Resend } from 'resend';

export type PasswordResetEmailData = {
  to: string;
  name: string;
  resetLink: string;
  isNewUser: boolean;
};

export type NewDocumentEmailData = {
  to: string;
  recipientName: string;
  recipientRole: UserRole;
  documentTitle: string;
  clubName: string;
  submittedBy: string;
  documentId: string;
};

export type DocumentRejectionEmailData = {
  to: string;
  clubName: string;
  documentTitle: string;
  rejectedByFacultyName: string;
  feedback: string;
  documentId: string;
};

export type DocumentQueryEmailData = {
  to: string;
  clubName: string;
  documentTitle: string;
  raisedByName: string;
  stepName: string;
  queryMessage: string;
  documentId: string;
};

export type FinancialDeadlineReminderEmailData = {
  to: string;
  studentName: string;
  documentTitle: string;
  daysLeft: number;
  documentId?: string;
  actionPath?: string;
};

export type ClubFinancialDeactivationEmailData = {
  to: string;
  clubName: string;
  documentTitle: string;
};

@Injectable()
export class EmailService {
  private readonly resend: Resend;
  private readonly from: string;
  private readonly frontendUrl: string;
  private readonly svnitLogoUrl: string;

  constructor() {
    this.resend = new Resend(process.env.RESEND_API_KEY);
    this.from = process.env.EMAIL_FROM || 'onboarding@resend.dev';
    this.frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    this.svnitLogoUrl = process.env.SVNIT_LOGO_URL || 'https://res.cloudinary.com/dgjlnl7sh/image/upload/v1782049195/NIT_Surat_Logo.svg_ou4yvr.png';
  }

  async sendNewDocumentNotification(
    data: NewDocumentEmailData,
  ): Promise<boolean> {
    const {
      to,
      recipientName,
      recipientRole,
      documentTitle,
      clubName,
      submittedBy,
      documentId,
    } = data;
    const reviewLink = `${this.frontendUrl}${this.getDashboardDocumentPath(
      recipientRole,
      documentId,
    )}`;

    try {
      const { error } = await this.resend.emails.send({
        from: `SAMPARK <${this.from}>`,
        to,
        subject: `New Document Pending Review - ${documentTitle}`,
        html: this.getNewDocumentEmailTemplate(
          recipientName,
          this.getRoleDisplayName(recipientRole),
          documentTitle,
          clubName,
          submittedBy,
          reviewLink,
        ),
      });

      if (error) {
        console.error('New document notification email error:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Email service error:', error);
      return false;
    }
  }

  async sendDocumentRejectionEmail(
    data: DocumentRejectionEmailData,
  ): Promise<boolean> {
    const {
      to,
      clubName,
      documentTitle,
      rejectedByFacultyName,
      feedback,
      documentId,
    } = data;
    const documentLink = `${this.frontendUrl}/dashboard/student/documents/${documentId}`;

    try {
      const { error } = await this.resend.emails.send({
        from: `SAMPARK <${this.from}>`,
        to,
        subject: `Document Rejected - ${documentTitle}`,
        html: this.getDocumentRejectionEmailTemplate(
          clubName,
          documentTitle,
          rejectedByFacultyName,
          feedback,
          documentLink,
        ),
      });

      if (error) {
        console.error('Document rejection notification email error:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Email service error:', error);
      return false;
    }
  }

  async sendPasswordResetEmail(data: PasswordResetEmailData): Promise<boolean> {
    const { to, name, resetLink, isNewUser } = data;

    const subject = isNewUser
      ? 'Welcome to SAMPARK - Set Your Password'
      : 'Reset Your Password - SAMPARK';

    const html = isNewUser
      ? this.getWelcomeEmailTemplate(name, resetLink)
      : this.getForgotPasswordTemplate(name, resetLink);

    try {
      const { error } = await this.resend.emails.send({
        from: `SAMPARK <${this.from}>`,
        to,
        subject,
        html,
      });

      if (error) {
        console.error('Email send error:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Email service error:', error);
      return false;
    }
  }

  async sendDocumentQueryEmail(data: DocumentQueryEmailData): Promise<boolean> {
    const {
      to,
      clubName,
      documentTitle,
      raisedByName,
      stepName,
      queryMessage,
      documentId,
    } = data;
    const documentLink = `${this.frontendUrl}/dashboard/student/documents/${documentId}`;

    try {
      const { error } = await this.resend.emails.send({
        from: `SAMPARK <${this.from}>`,
        to,
        subject: `Query Raised - ${documentTitle}`,
        html: this.getDocumentQueryEmailTemplate(
          clubName,
          documentTitle,
          raisedByName,
          stepName,
          queryMessage,
          documentLink,
        ),
      });

      if (error) {
        console.error('Document query notification email error:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Email service error:', error);
      return false;
    }
  }

  async sendFinancialDeadlineReminderEmail(
    data: FinancialDeadlineReminderEmailData,
  ): Promise<boolean> {
    const { to, studentName, documentTitle, daysLeft, documentId, actionPath } =
      data;
    const documentLink = documentId
      ? `${this.frontendUrl}/dashboard/student/documents/${documentId}`
      : `${this.frontendUrl}${actionPath || '/dashboard/student/financial'}`;

    try {
      const { error } = await this.resend.emails.send({
        from: `SAMPARK <${this.from}>`,
        to,
        subject: `Financial Approval Deadline Reminder - ${documentTitle}`,
        html: this.getFinancialDeadlineReminderTemplate(
          studentName,
          documentTitle,
          daysLeft,
          documentLink,
        ),
      });

      if (error) {
        console.error('Financial deadline reminder email error:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Email service error:', error);
      return false;
    }
  }

  async sendClubFinancialDeactivationEmail(
    data: ClubFinancialDeactivationEmailData,
  ): Promise<boolean> {
    const { to, clubName, documentTitle } = data;

    try {
      const { error } = await this.resend.emails.send({
        from: `SAMPARK <${this.from}>`,
        to,
        subject: `Club Deactivated - Financial Approval Deadline Missed`,
        html: this.getClubFinancialDeactivationTemplate(
          clubName,
          documentTitle,
        ),
      });

      if (error) {
        console.error('Club financial deactivation email error:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Email service error:', error);
      return false;
    }
  }

  private getWelcomeEmailTemplate(name: string, resetLink: string): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Welcome to SAMPARK</title>
</head>
<body style="margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f4f7fa;">
  <div style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
    <div style="background-color: #ffffff; border-radius: 16px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
      <!-- Header -->
      <div style="background: linear-gradient(135deg, #3b82f6 0%, #6366f1 100%); padding: 40px 30px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 700;">Welcome to SAMPARK</h1>
        <p style="color: #e0e7ff; margin: 10px 0 0 0; font-size: 16px;">Your account has been created</p>
      </div>
      
      <!-- Content -->
      <div style="padding: 40px 30px;">
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          Hello <strong>${name}</strong>,
        </p>
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          Your account has been created by the administrator. To get started, please set your password by clicking the button below:
        </p>
        
        <div style="text-align: center; margin: 35px 0;">
          <a href="${resetLink}" style="display: inline-block; background: linear-gradient(135deg, #3b82f6 0%, #6366f1 100%); color: #ffffff; text-decoration: none; padding: 16px 40px; border-radius: 8px; font-weight: 600; font-size: 16px; box-shadow: 0 4px 14px rgba(99, 102, 241, 0.4);">
            Set Your Password
          </a>
        </div>
        
        <p style="color: #6b7280; font-size: 14px; line-height: 1.6; margin: 0 0 15px 0;">
          Or copy and paste this link in your browser:
        </p>
        <p style="color: #3b82f6; font-size: 14px; word-break: break-all; background-color: #f3f4f6; padding: 12px; border-radius: 6px; margin: 0 0 25px 0;">
          ${resetLink}
        </p>
        
        <div style="background-color: #fef3c7; border-left: 4px solid #f59e0b; padding: 15px; border-radius: 0 8px 8px 0; margin: 25px 0;">
          <p style="color: #92400e; font-size: 14px; margin: 0;">
            <strong>⚠️ Important:</strong> This link will expire in 24 hours.
          </p>
        </div>
      </div>
      
      <!-- Footer -->
      <div style="background-color: #f9fafb; padding: 25px 30px; text-align: center; border-top: 1px solid #e5e7eb;">
        <p style="color: #9ca3af; font-size: 13px; margin: 0;">
          If you didn't expect this email, please contact your administrator.
        </p>
        <p style="color: #9ca3af; font-size: 13px; margin: 10px 0 0 0;">
          © ${new Date().getFullYear()} SAMPARK. All rights reserved.
        </p>
      </div>
    </div>
  </div>
</body>
</html>
    `;
  }

  private getNewDocumentEmailTemplate(
    recipientName: string,
    recipientRoleLabel: string,
    documentTitle: string,
    clubName: string,
    submittedBy: string,
    reviewLink: string,
  ): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New Document for Review</title>
</head>
<body style="margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f4f7fa;">
  <div style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
    <div style="background-color: #ffffff; border-radius: 16px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
      <!-- Header -->
      <div style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); padding: 40px 30px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 700;">New Document for Review</h1>
        <p style="color: #d1fae5; margin: 10px 0 0 0; font-size: 16px;">Action Required</p>
      </div>
      
      <!-- Content -->
      <div style="padding: 40px 30px;">
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          Hello <strong>${recipientName}</strong>,
        </p>
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          A new document has been assigned to you for review and approval in your ${recipientRoleLabel} dashboard.
        </p>
        
        <div style="background-color: #f3f4f6; border-radius: 8px; padding: 20px; margin: 25px 0;">
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="color: #6b7280; font-size: 14px; padding: 8px 0; vertical-align: top; width: 120px;">Document:</td>
              <td style="color: #111827; font-size: 14px; padding: 8px 0; font-weight: 600;">${documentTitle}</td>
            </tr>
            <tr>
              <td style="color: #6b7280; font-size: 14px; padding: 8px 0; vertical-align: top;">Club:</td>
              <td style="color: #111827; font-size: 14px; padding: 8px 0;">${clubName}</td>
            </tr>
            <tr>
              <td style="color: #6b7280; font-size: 14px; padding: 8px 0; vertical-align: top;">Submitted by:</td>
              <td style="color: #111827; font-size: 14px; padding: 8px 0;">${submittedBy}</td>
            </tr>
          </table>
        </div>
        
        <div style="text-align: center; margin: 35px 0;">
          <a href="${reviewLink}" style="display: inline-block; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #ffffff; text-decoration: none; padding: 16px 40px; border-radius: 8px; font-weight: 600; font-size: 16px; box-shadow: 0 4px 14px rgba(16, 185, 129, 0.4);">
            Review Document
          </a>
        </div>
        
        <p style="color: #6b7280; font-size: 14px; line-height: 1.6; margin: 0 0 15px 0;">
          Or copy and paste this link in your browser:
        </p>
        <p style="color: #3b82f6; font-size: 14px; word-break: break-all; background-color: #f3f4f6; padding: 12px; border-radius: 6px; margin: 0 0 25px 0;">
          ${reviewLink}
        </p>
      </div>
      
      <!-- Footer -->
      <div style="background-color: #f9fafb; padding: 25px 30px; text-align: center; border-top: 1px solid #e5e7eb;">
        <p style="color: #9ca3af; font-size: 13px; margin: 0;">
          This is an automated notification from SAMPARK.
        </p>
        <p style="color: #9ca3af; font-size: 13px; margin: 10px 0 0 0;">
          &copy; ${new Date().getFullYear()} SAMPARK. All rights reserved.
        </p>
      </div>
    </div>
  </div>
</body>
</html>
    `;
  }

  private getDocumentRejectionEmailTemplate(
    clubName: string,
    documentTitle: string,
    rejectedByFacultyName: string,
    feedback: string,
    documentLink: string,
  ): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Document Rejected</title>
</head>
<body style="margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f4f7fa;">
  <div style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
    <div style="background-color: #ffffff; border-radius: 16px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
      <!-- Header -->
      <div style="background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); padding: 40px 30px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 700;">Document Rejected</h1>
        <p style="color: #fecaca; margin: 10px 0 0 0; font-size: 16px;">Action Required</p>
      </div>
      
      <!-- Content -->
      <div style="padding: 40px 30px;">
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          Hello <strong>${clubName}</strong>,
        </p>
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          Your document has been rejected by a faculty member. Please review the feedback below and take necessary action.
        </p>
        
        <div style="background-color: #f3f4f6; border-radius: 8px; padding: 20px; margin: 25px 0;">
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="color: #6b7280; font-size: 14px; padding: 8px 0; vertical-align: top; width: 120px;">Document:</td>
              <td style="color: #111827; font-size: 14px; padding: 8px 0; font-weight: 600;">${documentTitle}</td>
            </tr>
            <tr>
              <td style="color: #6b7280; font-size: 14px; padding: 8px 0; vertical-align: top;">Rejected by:</td>
              <td style="color: #111827; font-size: 14px; padding: 8px 0;">${rejectedByFacultyName}</td>
            </tr>
          </table>
        </div>

        <div style="background-color: #fef2f2; border-left: 4px solid #ef4444; padding: 15px; border-radius: 0 8px 8px 0; margin: 25px 0;">
          <p style="color: #991b1b; font-size: 13px; font-weight: 600; margin: 0 0 8px 0;">Rejection Feedback:</p>
          <p style="color: #7f1d1d; font-size: 14px; line-height: 1.6; margin: 0;">${feedback}</p>
        </div>
        
        <div style="text-align: center; margin: 35px 0;">
          <a href="${documentLink}" style="display: inline-block; background: linear-gradient(135deg, #3b82f6 0%, #6366f1 100%); color: #ffffff; text-decoration: none; padding: 16px 40px; border-radius: 8px; font-weight: 600; font-size: 16px; box-shadow: 0 4px 14px rgba(99, 102, 241, 0.4);">
            View Document
          </a>
        </div>
        
        <p style="color: #6b7280; font-size: 14px; line-height: 1.6; margin: 0 0 15px 0;">
          Or copy and paste this link in your browser:
        </p>
        <p style="color: #3b82f6; font-size: 14px; word-break: break-all; background-color: #f3f4f6; padding: 12px; border-radius: 6px; margin: 0 0 25px 0;">
          ${documentLink}
        </p>
      </div>
      
      <!-- Footer -->
      <div style="background-color: #f9fafb; padding: 25px 30px; text-align: center; border-top: 1px solid #e5e7eb;">
        <p style="color: #9ca3af; font-size: 13px; margin: 0;">
          This is an automated notification from SAMPARK.
        </p>
        <p style="color: #9ca3af; font-size: 13px; margin: 10px 0 0 0;">
          &copy; ${new Date().getFullYear()} SAMPARK. All rights reserved.
        </p>
      </div>
    </div>
  </div>
</body>
</html>
    `;
  }

  private getForgotPasswordTemplate(name: string, resetLink: string): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Password Reset Request - SAMPARK</title>
</head>
<body style="margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f8f9fa;">
  <div style="max-width: 600px; margin: 0 auto; padding: 20px;">
    <!-- Institutional Logo -->
    <div style="text-align: center; margin-bottom: 30px;">
      <img src="https://res.cloudinary.com/dgjlnl7sh/image/upload/v1782049195/NIT_Surat_Logo.svg_ou4yvr.png" alt="SVNIT Logo" style="width: 120px; height: auto; display: block; margin: 0 auto;">
      <p style="color: #64748b; font-size: 12px; margin: 10px 0 0 0; letter-spacing: 0.5px;">Sardar Vallabhbhai National Institute of Technology</p>
    </div>

    <!-- Main Container -->
    <div style="background-color: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden;">
      <!-- Header -->
      <div style="background-color: #1e3a5f; padding: 40px 30px; text-align: center; border-bottom: 3px solid #0f172a;">
        <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 700; letter-spacing: 0.3px;">Password Reset Request</h1>
        <p style="color: #cbd5e1; margin: 8px 0 0 0; font-size: 14px;">SAMPARK Account Security</p>
      </div>
      
      <!-- Content -->
      <div style="padding: 40px 30px;">
        <p style="color: #1e293b; font-size: 15px; line-height: 1.8; margin: 0 0 20px 0;">
          Dear <strong>${name}</strong>,
        </p>
        <p style="color: #334155; font-size: 15px; line-height: 1.8; margin: 0 0 25px 0;">
          We have received a request to reset the password associated with your SAMPARK account. To proceed with the password reset, please click the button below or use the link provided.
        </p>
        
        <!-- Action Button -->
        <div style="text-align: center; margin: 35px 0;">
          <a href="${resetLink}" style="display: inline-block; background-color: #1e3a5f; color: #ffffff; text-decoration: none; padding: 14px 36px; border-radius: 6px; font-weight: 600; font-size: 15px; letter-spacing: 0.3px; border: 2px solid #1e3a5f;">
            Reset Your Password
          </a>
        </div>
        
        <!-- Link Section -->
        <p style="color: #64748b; font-size: 13px; line-height: 1.6; margin: 0 0 12px 0; text-align: center;">
          If the button does not work, copy and paste this link into your browser:
        </p>
        <p style="color: #1e3a5f; font-size: 12px; word-break: break-all; background-color: #f1f5f9; padding: 14px 16px; border-radius: 4px; border-left: 3px solid #1e3a5f; margin: 0 0 30px 0; font-family: 'Courier New', monospace;">
          ${resetLink}
        </p>

        <!-- Security Notice -->
        <div style="background-color: #f0f9ff; border-left: 4px solid #1e3a5f; padding: 16px; border-radius: 0 4px 4px 0; margin: 25px 0;">
          <p style="color: #0c4a6e; font-size: 13px; line-height: 1.7; margin: 0;">
            <strong>Security Notice:</strong> This password reset link will expire in 1 hour from the time this email was sent. If you did not request this password reset, please do not click the link. Your account password will remain unchanged.
          </p>
        </div>

        <!-- Additional Security Information -->
        <div style="background-color: #f8fafc; padding: 16px; border-radius: 4px; margin: 20px 0;">
          <p style="color: #475569; font-size: 13px; line-height: 1.7; margin: 0;">
            <strong>Important:</strong> SAMPARK will never ask you to confirm your password or provide account details via email. Please do not share this reset link with anyone else.
          </p>
        </div>
      </div>
      
      <!-- Footer with IT Support Information -->
      <div style="background-color: #f1f5f9; padding: 25px 30px; text-align: center; border-top: 1px solid #e2e8f0;">
        <p style="color: #475569; font-size: 12px; line-height: 1.6; margin: 0 0 12px 0;">
          <strong>Need assistance?</strong> Contact the SVNIT IT Helpdesk
        </p>
        <p style="color: #64748b; font-size: 12px; margin: 0 0 14px 0;">
          Email: <span style="color: #1e3a5f; font-weight: 600;">itsupport@svnit.ac.in</span>
        </p>
        <p style="color: #94a3b8; font-size: 11px; line-height: 1.6; margin: 0;">
          If you did not request this password reset, please contact the IT Helpdesk immediately to secure your account.
        </p>
        <p style="color: #cbd5e1; font-size: 11px; margin: 12px 0 0 0;">
          &copy; ${new Date().getFullYear()} Sardar Vallabhbhai National Institute of Technology. All rights reserved.
        </p>
      </div>
    </div>

    <!-- Disclaimer -->
    <p style="color: #94a3b8; font-size: 11px; text-align: center; margin-top: 20px; line-height: 1.6;">
      This is an automated security notification from SAMPARK. Please do not reply to this email.
    </p>
  </div>
</body>
</html>
    `;
  }

  private getDocumentQueryEmailTemplate(
    clubName: string,
    documentTitle: string,
    raisedByName: string,
    stepName: string,
    queryMessage: string,
    documentLink: string,
  ): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Query Raised on Document</title>
</head>
<body style="margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f4f7fa;">
  <div style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
    <div style="background-color: #ffffff; border-radius: 16px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
      <div style="background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); padding: 40px 30px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 700;">Query Raised</h1>
        <p style="color: #fde68a; margin: 10px 0 0 0; font-size: 16px;">Review Needed</p>
      </div>

      <div style="padding: 40px 30px;">
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          Hello <strong>${clubName}</strong>,
        </p>
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          An authority has raised a query on your document. Please review the message below before the approval process continues.
        </p>

        <div style="background-color: #f3f4f6; border-radius: 8px; padding: 20px; margin: 25px 0;">
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="color: #6b7280; font-size: 14px; padding: 8px 0; vertical-align: top; width: 120px;">Document:</td>
              <td style="color: #111827; font-size: 14px; padding: 8px 0; font-weight: 600;">${documentTitle}</td>
            </tr>
            <tr>
              <td style="color: #6b7280; font-size: 14px; padding: 8px 0; vertical-align: top;">Raised by:</td>
              <td style="color: #111827; font-size: 14px; padding: 8px 0;">${raisedByName}</td>
            </tr>
            <tr>
              <td style="color: #6b7280; font-size: 14px; padding: 8px 0; vertical-align: top;">Stage:</td>
              <td style="color: #111827; font-size: 14px; padding: 8px 0;">${stepName}</td>
            </tr>
          </table>
        </div>

        <div style="background-color: #fffbeb; border-left: 4px solid #f59e0b; padding: 15px; border-radius: 0 8px 8px 0; margin: 25px 0;">
          <p style="color: #92400e; font-size: 13px; font-weight: 600; margin: 0 0 8px 0;">Query Message:</p>
          <p style="color: #78350f; font-size: 14px; line-height: 1.6; margin: 0;">${queryMessage}</p>
        </div>

        <div style="text-align: center; margin: 35px 0;">
          <a href="${documentLink}" style="display: inline-block; background: linear-gradient(135deg, #3b82f6 0%, #6366f1 100%); color: #ffffff; text-decoration: none; padding: 16px 40px; border-radius: 8px; font-weight: 600; font-size: 16px; box-shadow: 0 4px 14px rgba(99, 102, 241, 0.4);">
            View Document
          </a>
        </div>
      </div>

      <div style="background-color: #f9fafb; padding: 25px 30px; text-align: center; border-top: 1px solid #e5e7eb;">
        <p style="color: #9ca3af; font-size: 13px; margin: 0;">
          This is an automated notification from SAMPARK.
        </p>
        <p style="color: #9ca3af; font-size: 13px; margin: 10px 0 0 0;">
          &copy; ${new Date().getFullYear()} SAMPARK. All rights reserved.
        </p>
      </div>
    </div>
  </div>
</body>
</html>
    `;
  }

  private getFinancialDeadlineReminderTemplate(
    studentName: string,
    documentTitle: string,
    daysLeft: number,
    documentLink: string,
  ): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Financial Approval Reminder</title>
</head>
<body style="margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f4f7fa;">
  <div style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
    <div style="background-color: #ffffff; border-radius: 16px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
      <div style="background: linear-gradient(135deg, #f59e0b 0%, #ea580c 100%); padding: 40px 30px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 700;">Financial Approval Reminder</h1>
        <p style="color: #ffedd5; margin: 10px 0 0 0; font-size: 16px;">${daysLeft} day${daysLeft === 1 ? '' : 's'} left to submit</p>
      </div>

      <div style="padding: 40px 30px;">
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          Hello <strong>${studentName}</strong>,
        </p>
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          Your financial approval document is still pending submission. Please complete and submit it before the countdown expires.
        </p>

        <div style="background-color: #fff7ed; border-left: 4px solid #f59e0b; padding: 15px; border-radius: 0 8px 8px 0; margin: 25px 0;">
          <p style="color: #9a3412; font-size: 13px; font-weight: 600; margin: 0 0 8px 0;">Pending Document</p>
          <p style="color: #7c2d12; font-size: 14px; line-height: 1.6; margin: 0;">${documentTitle}</p>
        </div>

        <div style="text-align: center; margin: 35px 0;">
          <a href="${documentLink}" style="display: inline-block; background: linear-gradient(135deg, #f59e0b 0%, #ea580c 100%); color: #ffffff; text-decoration: none; padding: 16px 40px; border-radius: 8px; font-weight: 600; font-size: 16px; box-shadow: 0 4px 14px rgba(234, 88, 12, 0.35);">
            Open Document
          </a>
        </div>
      </div>

      <div style="background-color: #f9fafb; padding: 25px 30px; text-align: center; border-top: 1px solid #e5e7eb;">
        <p style="color: #9ca3af; font-size: 13px; margin: 0;">
          This is an automated reminder from SAMPARK.
        </p>
        <p style="color: #9ca3af; font-size: 13px; margin: 10px 0 0 0;">
          © ${new Date().getFullYear()} SAMPARK. All rights reserved.
        </p>
      </div>
    </div>
  </div>
</body>
</html>
    `;
  }

  private getClubFinancialDeactivationTemplate(
    clubName: string,
    documentTitle: string,
  ): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Club Deactivated</title>
</head>
<body style="margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f4f7fa;">
  <div style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
    <div style="background-color: #ffffff; border-radius: 16px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
      <div style="background: linear-gradient(135deg, #dc2626 0%, #b91c1c 100%); padding: 40px 30px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 700;">Club Deactivated</h1>
        <p style="color: #fecaca; margin: 10px 0 0 0; font-size: 16px;">Financial approval deadline missed</p>
      </div>

      <div style="padding: 40px 30px;">
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          Hello <strong>${clubName}</strong>,
        </p>
        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">
          Your club <strong>${clubName}</strong> has been deactivated because you failed to submit the financial approval <strong>${documentTitle}</strong> within the given time limit.
        </p>

        <div style="background-color: #fef2f2; border-left: 4px solid #dc2626; padding: 15px; border-radius: 0 8px 8px 0; margin: 25px 0;">
          <p style="color: #991b1b; font-size: 14px; line-height: 1.6; margin: 0;">
            Please submit a physical financial approval copy and contact the office clerk to get your club activated again.
          </p>
        </div>
      </div>

      <div style="background-color: #f9fafb; padding: 25px 30px; text-align: center; border-top: 1px solid #e5e7eb;">
        <p style="color: #9ca3af; font-size: 13px; margin: 0;">
          This is an automated notification from SAMPARK.
        </p>
        <p style="color: #9ca3af; font-size: 13px; margin: 10px 0 0 0;">
          &copy; ${new Date().getFullYear()} SAMPARK. All rights reserved.
        </p>
      </div>
    </div>
  </div>
</body>
</html>
    `;
  }

  private getDashboardDocumentPath(role: UserRole, documentId: string): string {
    switch (role) {
      case UserRole.FACULTY:
        return `/dashboard/faculty/documents/${documentId}`;
      case UserRole.OFFICE_CLERK:
        return `/dashboard/office/office-clerk/documents/${documentId}`;
      case UserRole.CHAIRMAN_F_SW:
        return `/dashboard/office/chairman/documents/${documentId}`;
      case UserRole.ASSOCIATE_DEAN_SW:
        return `/dashboard/office/associate-dean/documents/${documentId}`;
      case UserRole.DEAN_SW:
        return `/dashboard/office/dean/documents/${documentId}`;
      default:
        return `/dashboard/student/documents/${documentId}`;
    }
  }

  private getRoleDisplayName(role: UserRole): string {
    switch (role) {
      case UserRole.FACULTY:
        return 'Faculty';
      case UserRole.OFFICE_CLERK:
        return 'Office Clerk';
      case UserRole.CHAIRMAN_F_SW:
        return 'Chairman F&SW';
      case UserRole.ASSOCIATE_DEAN_SW:
        return 'Associate Dean SW';
      case UserRole.DEAN_SW:
        return 'Dean SW';
      default:
        return 'Authority';
    }
  }
}
