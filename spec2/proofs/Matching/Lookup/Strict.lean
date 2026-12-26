import Foundations.Sharing
import Matching.Lookup.Principal
namespace Strict
open Visible Shape Authority

-- Match a stored value, never a literal under an expected type.
-- Tags 61/63 agree with the reviewer's Nat/Int test. False direction
-- checks sources. True reverses the table to check destinations.
def edges (inside : Bool) : List (Nat × Nat) :=
  [(61,63),(61,64),(61,65),(63,64),(63,65)] ++ if inside then [] else [(64,65)]

def table (d inside : Bool) := if d then (edges inside).map Prod.swap else edges inside

-- Unary positions in Option, Result (success), Vector and Seq.
def wraps (f : Shape) := [atom 40,atom 41,atom 42,atom 43].contains f

inductive Proper (d : Bool) : Bool → Shape → Shape → Prop
 | leaf (h : (i,j) ∈ table d b) : Proper d b (atom i) (atom j)
 | lift (w : wraps f) (h : Proper d true a c) : Proper d b (app f a) (app f c)

theorem reverse (p : Proper d b x y) : Proper (!d) b y x := by
  induction p with
  | leaf h =>
    apply Proper.leaf
    cases d <;> cases b <;> simp [table,edges] at * <;> grind
  | lift w _ ih => exact .lift w ih

theorem different (h : Proper d b x y) : x ≠ y := by
  induction h with
  | @leaf i j b m =>
    intro eq
    have := Shape.atom.inj eq
    cases d <;> cases b <;> simp [table,edges] at m <;> grind
  | lift _ _ ih => simp [ih]

theorem sameSize (h : Proper d b x y) : weight x = weight y := by
  induction h with
  | leaf => rfl
  | lift _ _ ih => simp [weight,ih]

-- Ordinary first-order input: substitution cannot change a type
-- constructor into one of the four designated wrappers.
def regular : Shape → Prop
 | .app f x => (∀ u, wraps (act u f) = wraps f) ∧ regular x
 | _ => True

def side (d b : Bool) : Shape → Bool
 | hole _ => true
 | atom n => (table d b).any fun e => e.1 == n
 | app f x => wraps f && side d true x

theorem sideIff (d b : Bool) (x : Shape) (hx : regular x) :
    side d b x ↔ ∃ s y, Proper d b (act s x) y := by
  induction x generalizing b with
  | hole i =>
    refine ⟨fun _ => ?_,fun _ => rfl⟩
    cases d
    · exact ⟨fun _ => atom 61,atom 63,.leaf (by cases b <;> decide)⟩
    · exact ⟨fun _ => atom 63,atom 61,.leaf (by cases b <;> decide)⟩
  | atom i =>
    constructor
    · intro a
      obtain ⟨⟨j,k⟩,m,e⟩ := List.any_eq_true.mp a
      have h : j = i := beq_iff_eq.mp e
      exact ⟨hole,atom k,.leaf (h ▸ m)⟩
    · rintro ⟨s,y,h⟩
      rw [act] at h
      cases h with
      | leaf m => exact List.any_eq_true.mpr ⟨_,m,by simp⟩
  | app f x _ ih =>
    rw [side,Bool.and_eq_true,ih true hx.2]
    constructor
    · rintro ⟨w,s,y,h⟩
      exact ⟨s,_,Proper.lift ((hx.1 s).trans w) h⟩
    · rintro ⟨s,y,h⟩
      rw [act] at h
      cases h with
      | lift w a => exact ⟨(hx.1 s).symm.trans w,s,_,a⟩

def against (d b : Bool) (i : Nat) (x : Shape) :=
    decide (i ∉ fv x) && side d b x

theorem againstIff (d b : Bool) (i : Nat) (x : Shape) (hx : regular x) :
    against d b i x ↔ ∃ s : Sub, Proper d b (act s x) (s i) := by
  rw [against,Bool.and_eq_true,sideIff d b x hx]
  simp only [decide_eq_true_eq]
  constructor
  · rintro ⟨fresh,s,y,h⟩
    let u : Sub := fun j => if j = i then y else s j
    have e : act u x = act s x := (Sharing.agreeTerm ..).mpr fun j m =>
      by have neq : j ≠ i := by rintro rfl; contradiction
         simp [u,neq]
    exact ⟨u,by rw [e,show u i = y by simp [u]]; exact h⟩
  · rintro ⟨s,h⟩
    refine ⟨fun mem => ?_,s,_,h⟩
    have ne : hole i ≠ x := by rintro rfl; exact different h rfl
    exact (Nat.ne_of_lt ((occurs i x mem s).2 ne)) (sameSize h).symm
end Strict
