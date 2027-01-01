import Implied.Terms
namespace ConstraintStudy
namespace Contexts
open CT CT.T
structure World where
  fam : CT.DB
  table : Evidence.DB
  owner : Nat → Nat
inductive Event where
  | fail (h c : Nat)
  | use (h c implementation : Nat)
  | need (s : T) (c : Nat)
  deriving DecidableEq, Repr
open Event
abbrev Goals := List (T × Nat)

-- Record each projected owner's obligation before reducing the expression.
def guards (w : World) : T → Goals
  | v _ | con _ => []
  | ap f x => guards w f ++ guards w x
  | proj p s => guards w s ++ [(s,w.owner p)]

def goals (w : World) (s : T) (c : Nat) := guards w s ++ [(s,c)]

-- The committed provider and all demanded argument predicates are
-- selected using only a known head. Open subjects remain whole.
def plan (w : World) : T → Nat → List Event
  | v i,c => [need (v i) c]
  | proj p s,c => [need (proj p s) c]
  | con h,c => match w.table h c with
    | some ent => [use h c ent.provider]
    | none => [fail h c]
  | ap f a,c => match root f with
    | none => [need (ap f a) c]
    | some h => plan w f c ++
        (Evidence.demands w.table h (args f).length c).flatMap (plan w a)

def resume (w : World) (ρ : Sub) : Event → List Event
  | need s c => plan w (run w.fam ρ s) c
  | e => [e]

theorem narrow (w : World) (s : T) (c : Nat) {t : T} {d : Nat}
    (m : need t d ∈ plan w s c) : root t = none := by
  induction s generalizing c with
  | v | proj => simp [plan] at m; rw [m.1]; rfl
  | con h => simp only [plan] at m; split at m <;> simp at m
  | ap f a ih ik =>
    cases e : root f with
    | none => simp [plan,e] at m; rw [m.1]; exact e
    | some h =>
      simp only [plan,e,List.mem_append,List.mem_flatMap] at m
      rcases m with left|⟨z,_,right⟩
      · exact ih _ left
      · exact ik z right

theorem substitute (w : World) (ρ : Sub) (s : T) (c : Nat) :
    plan w (run w.fam ρ s) c = (plan w s c).flatMap (resume w ρ) := by
  induction s generalizing c with
  | v | proj => simp [plan,resume]
  | con h => simp only [run,plan]; cases w.table h c <;> simp [resume]
  | ap f a ih ik =>
    cases e : root f with
    | none => simp [plan,e,resume]
    | some h =>
      obtain ⟨hh,aa⟩ := fixed w.fam ρ e
      simp only [run,plan,e,hh,aa,List.length_map,List.flatMap_append,
        List.flatMap_assoc,ih,funext ik]

def atUse (w : World) (ρ : Sub) (gs : Goals) :=
  gs.flatMap fun g => plan w (run w.fam ρ g.1) g.2

-- Any fixed downstream test of this trace has exactly the same result.
-- New obligations in a substitution itself belong to its introducer.
theorem forwarding (w : World) (ρ σ : Sub) (gs : Goals) :
    (atUse w σ gs).flatMap (resume w ρ) = atUse w (run w.fam ρ ∘ σ) gs := by
  unfold atUse
  rw [List.flatMap_assoc]
  apply congrArg (fun f => List.flatMap f gs)
  funext g
  rw [←substitute, stages]

theorem printResidual (w : World) (ρ : Sub) (gs : Goals) :
    (atUse w v gs).flatMap (resume w ρ) = atUse w ρ gs := by
  rw [forwarding]; rfl

-- Stable provider steps are installed locally. The signature needs
-- only unresolved requests. Missing concrete providers fail immediately.
def pending : Event → Goals
  | need s c => [(s,c)]
  | _ => []
def check : Event → Bool
  | fail .. => false
  | _ => true
def permit (predicate : T → Nat → Bool) : Event → Bool
  | need s c => predicate s c
  | e => check e

theorem residualExact (w : World) (ρ : Sub) (es : List Event) (test : T → Nat → Bool) :
    (es.flatMap (resume w ρ)).all (permit test) =
      (es.all check && (atUse w ρ (es.flatMap pending)).all (permit test)) := by
  induction es with
  | nil => rfl
  | cons e es ih =>
    cases e <;> simp [resume,pending,permit,check,atUse] at ih ⊢ <;> simp [ih,Bool.and_left_comm]

theorem qualified (w : World) (ρ : Sub) (gs : Goals) (test : T → Nat → Bool) :
    (atUse w ρ gs).all (permit test) =
      ((atUse w v gs).all check &&
       (atUse w ρ ((atUse w v gs).flatMap pending)).all (permit test)) := by
  rw [←residualExact, printResidual]
end Contexts
end ConstraintStudy
