export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type SubmissionCategory =
  | 'Nature'
  | 'Astrophotography'
  | 'Urban Theme'
  | 'Structures'
  | 'Miniature'
  | 'Portraits'
  | 'Clouds'
  | 'Urban'
  | 'Structure'
  | 'Miniatures'

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          username: string
          email: string
          avatar_url: string | null
          avatar_path: string | null
          cloudinary_public_id: string | null
          ip_address: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          username: string
          email: string
          avatar_url?: string | null
          avatar_path?: string | null
          cloudinary_public_id?: string | null
          ip_address?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          username?: string
          email?: string
          avatar_url?: string | null
          avatar_path?: string | null
          cloudinary_public_id?: string | null
          ip_address?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          }
        ]
      }
      submissions: {
        Row: {
          id: string
          user_id: string
          slot: number
          image_url: string
          image_path: string | null
          cloudinary_public_id: string | null
          category: SubmissionCategory
          is_color_graded: boolean
          title: string | null
          description: string | null
          votes_count: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          slot?: number
          image_url: string
          image_path?: string | null
          cloudinary_public_id?: string | null
          category: SubmissionCategory
          is_color_graded?: boolean
          title?: string | null
          description?: string | null
          votes_count?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          user_id?: string
          slot?: number
          image_url?: string
          image_path?: string | null
          cloudinary_public_id?: string | null
          category?: SubmissionCategory
          is_color_graded?: boolean
          title?: string | null
          description?: string | null
          votes_count?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "submissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          }
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      check_username_available: {
        Args: { p_username: string }
        Returns: boolean
      }
      get_email_by_username: {
        Args: { p_username: string }
        Returns: string | null
      }
      increment_submission_votes: {
        Args: { p_submission_id: string }
        Returns: number
      }
    }
    Enums: {
      submission_category: SubmissionCategory
    }
  }
}
