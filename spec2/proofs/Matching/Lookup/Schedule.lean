import Matching.Lookup.Equality
namespace Schedule
open Visible Shape Strict Must Lookup Authority

-- One work list. 'edge' is a stored argument, not the head of a fresh
-- literal or a callback adapter. Transparent container facts can be added
-- to the initial equations (see Prefix). No deferred alternative is tried.
inductive Job
 | name (task : Lookup.Task)
 | edge (src dst : Shape)

def future (s : Sub) (x y : Shape) :=
  ∃ u, Proper false false (act u (act s x)) (act u (act s y))

def holds (partialInfo : Bool) (s : Sub) : Job → Prop
 | .name t => met partialInfo s t
 | .edge x y => act s x = act s y ∨
      if partialInfo then future s x y else Proper false false (act s x) (act s y)

def modelsAll (r : Bool) (ps : Equations) (js : List Job) (s : Sub) :=
  solves s ps ∧ ∀ j ∈ js, holds r s j

-- Only malformed higher-kinded spines escape this fragment. The test is
-- executable; higher-kinded variables are not used as apply heads.
def firstOrder : Shape → Bool
 | app (atom _) x => firstOrder x
 | app (app _ _) x => firstOrder x
 | app (hole _) _ => false
 | _ => true

theorem soundFO (t : Shape) (h : firstOrder t) : regular t := by
  induction t with
  | app f x _ ih =>
    cases f with
    | hole => contradiction
    | atom => exact ⟨fun _ => rfl,ih h⟩
    | app a b =>
      exact ⟨by intro s; simp [wraps,act],ih h⟩
  | _ => trivial

def impossibleEq : Equations := [(atom 0,atom 1)]
def action (s : Sub) : Job → Option Equations
 | .name t => (readAt s t).map (fun n => (t.entry n).getD impossibleEq)
 | .edge x y =>
    if possible false (act s x) (act s y) then none else some [(x,y)]

def valid (s : Sub) : Job → Bool
 | .name _ => true
 | .edge x y => firstOrder (act s x) && firstOrder (act s y)

theorem idle (v : valid s j) (h : action s j = none) :
    holds true s j := by
  cases j with
  | name t =>
    cases a : readAt s t <;> simp_all [action,holds,met]
  | edge x y =>
    simp [action] at h
    simp [valid] at v
    exact Or.inr ((possibleIff _ _ _ (soundFO _ v.1) (soundFO _ v.2)).mp h)

theorem forcedStep (b : Check.Best ps s) (v : valid s j)
    (h : action s j = some more) (u : Sub) (ok : solves u ps) (r : Bool) :
    holds r u j ↔ solves u more := by
  cases j with
  | name t =>
    cases a : readAt s t with
    | none => simp [action,a] at h
    | some n =>
      have e := (forced b t.subject n).mp a u ok
      simp [action,a] at h
      subst more
      cases z : t.entry n <;> simp [holds,met,readAt,e,z,impossibleEq,solves,act]
  | edge x y =>
    simp [valid] at v
    rw [action] at h
    split at h
    · contradiction
    next k =>
      have no := (necessary b (soundFO _ v.1) (soundFO _ v.2)).mp (by simpa using k)
      have noFuture : ¬ future u x y := by
        rintro ⟨w,p⟩
        rw [←comp,←comp] at p
        exact different p (no _ (Sharing.post ok w) (Or.inr p))
      have noNow : ¬ Proper false false (act u x) (act u y) :=
        fun p => different p (no u ok (Or.inr p))
      cases h
      cases r <;> simp [solves,holds,noFuture,noNow]

theorem move (b : Check.Best ps s) (v : valid s j)
    (perm : js.Perm (j::rest)) (h : action s j = some more) (u : Sub) (r : Bool) :
    modelsAll r ps js u ↔ modelsAll r (ps ++ more) rest u := by
  by_cases ok : solves u ps
  · simp [modelsAll,perm.mem_iff,concat,ok,forcedStep b v h u ok r]
  · simp [modelsAll,concat,ok]
end Schedule
