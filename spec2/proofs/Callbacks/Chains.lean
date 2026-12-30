import Callbacks.Boundary
namespace CallStudy
namespace Chains
open Spine Construction

-- A concrete lower bound at some conversion site is necessary for the
-- no-destination selector. No sources means no decision, not a default.
theorem minimum (ps : Parts) (u : T) (h : accepts ps u) (ne : ps ≠ []) :
    ∃ t, finish ps none = some t ∧ t ≤ u := by
  have non : ps.map Prod.snd ≠ [] := by simpa
  obtain ⟨t,ht⟩ := Option.ne_none_iff_exists'.mp
    (mt List.max?_eq_none_iff.mp non)
  rw [List.max?_eq_some_iff] at ht
  obtain ⟨⟨m,hm,em⟩,top⟩ := (show (∃ m ∈ ps, m.2 = t) ∧ _ from
    ⟨List.mem_map.mp ht.1, ht.2⟩)
  have low : t ≤ u := em ▸ (show m.2 ≤ u from (h m hm).1)
  refine ⟨t,(Boundary.supplied ..).mpr ⟨?_,m,hm,em⟩,low⟩
  intro p hp
  have le := top p.2 (List.mem_map.mpr ⟨p,hp,rfl⟩)
  have legal := h p hp
  refine ⟨le,fun st two three => ?_⟩
  change t.val ≤ u.val at low
  exact legal.2 st two (by omega)

theorem least (ps : Parts) (t : T) :
    finish ps none = some t ↔ ps ≠ [] ∧ accepts ps t ∧ ∀ u, accepts ps u → t ≤ u := by
  constructor
  · intro h
    obtain ⟨a,⟨p,m,_⟩⟩ := (Boundary.supplied ..).mp h
    exact ⟨by intro e; simp [e] at m,a,fun _ => witness h⟩
  · rintro ⟨ne,a,le⟩
    obtain ⟨u,b,l⟩ := minimum ps t a ne
    have := le u ((Boundary.supplied ..).mp b).1
    rwa [show t = u from Fin.ext (Nat.le_antisymm this l)]

theorem both (ps qs : Parts) (u) :
    accepts (ps ++ qs) u ↔ accepts ps u ∧ accepts qs u := by
  simp [accepts,or_imp,forall_and]

inductive Plan where
  | fresh (parts : Parts)
  | stored (t : T)
  | bad
open Plan
def parts : Plan → Option Parts
  | fresh xs => some xs
  | stored t => some [(true,t)]
  | bad => none
def join : Plan → Plan → Plan
  | bad,_ | _,bad => bad
  | stored x,stored y => match joinAt true x y with
    | some t => stored t
    | none => bad
  | fresh xs,fresh ys => fresh (xs ++ ys)
  | fresh xs,stored y => fresh (xs ++ [(true,y)])
  | stored x,fresh ys => fresh ((true,x) :: ys)
def can (p : Plan) (u : T) := ∃ ps, parts p = some ps ∧ accepts ps u
def empty (p : Plan) := parts p = some []

theorem storedJoin : ∀ x y u : T,
    can (join (stored x) (stored y)) u ↔ fits true x u ∧ fits true y u := by
  intro x y u
  simp only [join,can]
  split
  · next t h =>
    simp [parts,accepts]
    exact (by decide : ∀ i j k t : T, joinAt true i j = some t →
      (fits true t k ↔ fits true i k ∧ fits true j k)) x y u t h
  · next h =>
    simp only [parts,reduceCtorEq,false_and,exists_false]
    exact (by decide : ∀ i j k : T, joinAt true i j = none →
      (False ↔ fits true i k ∧ fits true j k)) x y u h

theorem merged (p q u) : can (join p q) u ↔ can p u ∧ can q u := by
  cases p <;> cases q
  case stored.stored => rw [storedJoin]; simp [can,parts,accepts]
  all_goals simp [join,can,parts,accepts,or_imp,forall_and] <;> grind

theorem emptyJoin (p q) : empty (join p q) ↔ empty p ∧ empty q := by
  cases p <;> cases q
  case stored.stored x y => cases h : joinAt true x y <;> simp [join,h,empty,parts]
  all_goals simp [join,empty,parts]

inductive Tree where
  | literal (xs : List T)
  | value (t : T)
  | concat (l r : Tree)
  | relay (e : Tree)
open Tree
def compile : Tree → Plan
  | literal xs => fresh (xs.map fun t => (false,t))
  | value t => stored t
  | concat l r => join (compile l) (compile r)
  | relay e => compile e
def flat : Tree → Parts
  | literal xs => xs.map fun t => (false,t)
  | value t => [(true,t)]
  | concat l r => flat l ++ flat r
  | relay e => flat e

theorem acceptsTree (e u) : can (compile e) u ↔ accepts (flat e) u := by
  induction e <;> simp_all [compile,flat,merged,both] <;> simp [can,parts]
theorem emptyTree (e) : empty (compile e) ↔ flat e = [] := by
  induction e <;> simp_all [compile,flat,emptyJoin] <;> simp [empty,parts]

def run (p : Plan) (d : Option T) := (parts p).bind (finish · d)
theorem flatSelection (e d) : run (compile e) d = finish (flat e) d := by
  have a := acceptsTree e
  have n := emptyTree e
  unfold can at a
  unfold empty at n
  unfold run
  apply Option.ext
  intro t
  cases h : parts (compile e) <;> simp only [h] at n a
  · have no : ¬ accepts (flat e) t := by simpa using (a t).symm
    cases d <;> simp [Construction.exact,chosen,no]
  · simp only [Option.some.injEq,exists_eq_left'] at a
    cases d
    · simp only [Option.bind_some,least,a,Option.some.injEq] at *
      simp [n]
    · simp [Construction.exact,chosen,a]

theorem grouping (e f d) (h : ∀ p, p ∈ flat e ↔ p ∈ flat f) :
    run (compile e) d = run (compile f) d := by
  rw [flatSelection,flatSelection,Construction.order h]
end Chains
end CallStudy
