import Implied.Outputs
namespace ConstraintStudy
namespace CT
-- Typed input assumed. A projection is an operation, never a free constructor.
inductive T where
  | v (i : Nat)
  | con (h : Nat)
  | ap (f x : T)
  | proj (p : Nat) (owner : T)
  deriving DecidableEq, Repr
open T
abbrev Sub := Nat → T
-- p identifies a projection. Its provider is chosen by the owner's head.
-- A template is an ordinary, projection-free expression over slot numbers.
abbrev DB := Nat → Nat → Option Visible.Shape
def root : T → Option Nat
  | v _ | proj .. => none
  | con h => some h
  | ap f _ => root f
def args : T → List T
  | ap f x => args f ++ [x]
  | _ => []
def instantiate (xs : List T) : Visible.Shape → T
  | .hole i => xs[i]?.getD (con 999)
  | .atom i => con i
  | .app f x => ap (instantiate xs f) (instantiate xs x)

-- A missing template at a known head is ill formed. Keep its owner
-- obligation separately. A validated table has a template for every provider.
def project (db : DB) (p : Nat) (s : T) : T :=
  match (root s).bind (db p) with
  | none => proj p s
  | some t => instantiate (args s) t

def run (db : DB) (ρ : Sub) : T → T
  | v i => ρ i
  | con h => con h
  | ap f x => ap (run db ρ f) (run db ρ x)
  | proj p s => project db p (run db ρ s)

theorem fixed (db : DB) (ρ : Sub) {s : T} {h : Nat} (e : root s = some h) :
    root (run db ρ s) = some h ∧ args (run db ρ s) = (args s).map (run db ρ) := by
  induction s with
  | v | proj => cases e
  | con => exact ⟨e,rfl⟩
  | ap f x ih _ => exact ⟨(ih e).1,by simp [run,args,(ih e).2]⟩

theorem substTemplate (db : DB) (ρ : Sub) (xs : List T) (t : Visible.Shape) :
    run db ρ (instantiate xs t) = instantiate (xs.map (run db ρ)) t := by
  induction t with
  | hole i =>
    simp only [instantiate,List.getElem?_map]
    cases xs[i]? <;> rfl
  | atom => rfl
  | app f x ih ik => simp [instantiate,run,ih,ik]

theorem forward (db : DB) (ρ : Sub) (p : Nat) (s : T) :
    run db ρ (project db p s) = project db p (run db ρ s) := by
  cases e : root s with
  | none => simp [project,e,run]
  | some h =>
    obtain ⟨hh,aa⟩ := fixed db ρ e
    unfold project
    rw [hh,e,aa]
    cases g : db p h <;> simp [g,run,project,hh,substTemplate]

theorem stages (db : DB) (ρ σ : Sub) (s : T) :
    run db ρ (run db σ s) = run db (run db ρ ∘ σ) s := by
  induction s <;> simp_all [run,forward]

theorem normalizeOnce (db : DB) (ρ : Sub) (s : T) :
    run db ρ (run db v s) = run db ρ s := by
  rw [stages]; rfl
end CT
end ConstraintStudy
