import Implied.Examples
namespace ConstraintStudy
namespace Layers
open Recipe Ty Fixed

-- An additional phase after ordinary unification and merging answers.
-- All tests depend on membership, never the order of the equations.
def sides (ps : Eqs) (i : Nat) : List Ty :=
  ps.flatMap fun (a,b) => if a = v i then [b] else if b = v i then [a] else []

theorem side (ps : Eqs) (i : Nat) (t : Ty) :
    t ∈ sides ps i ↔ (v i,t) ∈ ps ∨ (t,v i) ∈ ps := by
  induction ps with
  | nil => simp [sides]
  | cons p ps ih =>
    obtain ⟨a,b⟩ := p
    unfold sides at *
    rw [List.flatMap_cons,List.mem_append,ih]
    by_cases e : a = v i
    · subst a; simp; grind
    · by_cases f : b = v i
      · subst b; simp [e]; grind
      · simp [e,f,Ne.symm e,Ne.symm f]

def single : List Ty → Option Ty
  | [] => none
  | t::tail => if tail.all (· == t) then some t else none

theorem single_iff (xs : List Ty) (t : Ty) :
    single xs = some t ↔ t ∈ xs ∧ ∀ u ∈ xs, u = t := by
  cases xs with
  | nil => simp [single]
  | cons a xs =>
    simp [single]; grind

def ready (ps : Eqs) (i : Nat) : Option Ty := do
  let t ← single (sides ps i)
  if (vars t).all (fun j => (sides ps j).isEmpty) then some t else none

theorem can (ps : Eqs) (i : Nat) (t : Ty) :
    ready ps i = some t ↔
      t ∈ sides ps i ∧ (∀ u ∈ sides ps i, u = t) ∧
        ∀ j ∈ vars t, ∀ u, u ∉ sides ps j := by
  unfold ready
  cases h : single (sides ps i) with
  | none =>
    change (none : Option Ty) = some t ↔ _
    rw [iff_false_intro (show (none : Option Ty) ≠ some t by simp),false_iff]
    intro ⟨a,b,_⟩
    rw [(single_iff _ _).mpr ⟨a,b⟩] at h
    contradiction
  | some u =>
    have I := (single_iff _ _).mp h
    by_cases e : u = t
    · subst u
      simp [I.1,List.eq_nil_iff_forall_not_mem]
      exact fun _ => I.2
    · simp [show ¬(∀ w ∈ sides ps i, w = t) from fun k => e (k u I.1),e]

def wave (ps : Eqs) : Env := fun i => (ready ps i).getD (v i)
theorem represents (ps : Eqs) (s : Env) (d : Table) (h : holds d s ps) :
    run d s ∘ wave ps = s := by
  funext i
  simp only [Function.comp_apply,wave]
  cases e : ready ps i with
  | none => rfl
  | some t =>
    rcases (side ..).mp ((can ..).mp e).1 with l|r
    · exact (h _ l).symm
    · exact h _ r

theorem exactStep (d : Table) (s : Env) (ps : Eqs) :
    (holds d s ps → run d s ∘ wave ps = s ∧ holds d s (map d (wave ps) ps)) ∧
    (holds d s (map d (wave ps) ps) → holds d (run d s ∘ wave ps) ps) := by
  rw [mapped]
  constructor
  · intro h
    rw [represents ps s d h]
    exact ⟨rfl,h⟩
  · exact id

theorem sameWave (ps qs : Eqs) (h : ∀ i t, t ∈ sides ps i ↔ t ∈ sides qs i) :
    wave ps = wave qs := by
  funext i
  have e : ready ps i = ready qs i := by
    have eq (t : Ty) : ready ps i = some t ↔ ready qs i = some t := by
      simp only [can,h]
    cases l : ready ps i with
    | some t => exact ((eq t).mp l).symm
    | none =>
      cases r : ready qs i with
      | none => rfl
      | some t => rw [←l]; exact (eq t).mpr r
  simp [wave,e]

theorem permuted (d : Table) (ps qs : Eqs) (h : ps.Perm qs) :
    wave ps = wave qs ∧ (map d (wave ps) ps).Perm (map d (wave qs) qs) := by
  have e := sameWave ps qs (by intro i t; simp only [side,h.mem_iff])
  rw [e]
  exact ⟨rfl,h.map _⟩

theorem independent (ps : Eqs) (i j : Nat) (t u : Ty)
    (a : ready ps i = some t) (b : ready ps j = some u) : j ∉ vars t :=
  fun h => ((can ..).mp a).2.2 j h u ((can ..).mp b).1

open Examples
#guard wave (reduce table problem) 0 == x
#guard wave (reduce table other) 1 == y
#guard wave (reduce table [(x,item (zip y (op int)))]) 0 == pair (item y) int
#guard wave [(x,item y),(x,item y)] 0 == item y
#guard wave [(x,item y),(x,item (v 2))] 0 == x
#guard wave [(x,item y),(y,item (v 2))] 1 == item (v 2)

-- Iterate just this layer, independently of the ordinary unifier. A
-- caller may insert an ordinary phase whenever more equalities emerge.
def layers (d : Table) (ps : Eqs) : Nat → Result
  | 0 => ⟨v,reduce d ps⟩
  | n+1 =>
    let qs := reduce d ps
    let w := wave qs
    let r := layers d (map d w qs) n
    ⟨run d r.sub ∘ w,r.rest⟩

theorem permutations (d : Table) (n : Nat) (ps qs : Eqs) (h : ps.Perm qs) :
    (layers d ps n).sub = (layers d qs n).sub ∧
    (layers d ps n).rest.Perm (layers d qs n).rest := by
  have p (a b : Eqs) (e : a.Perm b) : (reduce d a).Perm (reduce d b) := by
    unfold reduce map
    exact (e.map _).flatMap_right _
  induction n generalizing ps qs with
  | zero => exact ⟨rfl,p _ _ h⟩
  | succ n ih =>
    have step := permuted d _ _ (p _ _ h)
    have child := ih _ _ step.2
    simp only [layers]
    constructor
    · rw [child.1,step.1]
    · exact child.2

theorem preserve (d : Table) (n : Nat) (ps : Eqs) (s : Env) :
    let r := layers d ps n
    (holds d s ps → run d s ∘ r.sub = s ∧ holds d s r.rest) ∧
    (holds d s r.rest → holds d (run d s ∘ r.sub) ps) := by
  induction n generalizing ps with
  | zero => exact ⟨fun h => ⟨rfl,(reduced ..).mpr h⟩,fun h => (reduced ..).mp h⟩
  | succ n ih =>
    let qs := reduce d ps
    let w := wave qs
    let child := layers d (map d w qs) n
    have comp : run d s ∘ (run d child.sub ∘ w) = run d (run d s ∘ child.sub) ∘ w :=
      funext fun _ => compose ..
    have childLaw := ih (map d w qs)
    change (holds d s ps → run d s ∘ (run d child.sub ∘ w) = s ∧ holds d s child.rest) ∧
      (holds d s child.rest → holds d (run d s ∘ (run d child.sub ∘ w)) ps)
    rw [comp]
    constructor
    · intro h
      have k := (exactStep d s qs).1 ((reduced ..).mpr h)
      have sol : run d s ∘ child.sub = s ∧ holds d s child.rest := childLaw.1 k.2
      rw [sol.1]
      exact ⟨k.1,sol.2⟩
    · exact fun h => (reduced ..).mp ((mapped ..).mp (childLaw.2 h))

#guard (layers table problem 2).rest != []
#guard (layers table other 2).rest != []
#guard (layers table [(x,item y),(y,item (v 2))] 2).sub 0 == item (item (v 2))
#guard (layers table [(x,item y),(y,item (v 2))] 2).rest == []
#guard (layers table [(x,item (zip (v 2) (v 3)))] 1).rest == []
#guard (layers table [(x,item (zip (v 2) (v 3)))] 1).sub 0 == pair (item (v 2)) (item (v 3))
end Layers
end ConstraintStudy
