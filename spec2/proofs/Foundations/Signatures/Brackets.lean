import Foundations.Signatures.Notation
namespace Short.Print
open Tok

-- Nonempty lists have no trailing comma between the last class and '>'.
-- The empty requirement list emits no angle brackets. Context: a function
-- header, immediately followed by its parameter list.
def entries : List Want → Stream
  | [] => [gt]
  | w :: ws => write w.target ++ [colon,cap w.op] ++
      if ws.isEmpty then [gt] else comma :: entries ws

def brackets (ws : List Want) := if ws.isEmpty then [] else lt :: entries ws

def parseEntries : Nat → Stream → Option (List Want × Stream)
  | 0,_ => none
  | n+1,ts => match read n .value ts with
    | some (t,colon :: cap c :: gt :: more) => some ([⟨t,c⟩],more)
    | some (t,colon :: cap c :: comma :: more) => match parseEntries n more with
      | some (rest,last) => some (⟨t,c⟩ :: rest,last)
      | none => none
    | _ => none

def parse (fuel : Nat) : Stream → Option (List Want × Stream)
  | lt :: ts => parseEntries fuel ts
  | lp :: ts => some ([],lp :: ts)
  | _ => none

def budget : List Want → Nat
  | [] => 1
  | w :: ws => max (depth w.target) (budget ws) + 1

theorem entryRound (ws : List Want) (after : Stream) (fuel : Nat)
    (n : ws ≠ []) (h : budget ws ≤ fuel) :
    parseEntries fuel (entries ws ++ after) = some (ws,after) := by
  induction ws generalizing fuel with
  | nil => contradiction
  | cons w ws ih =>
    simp only [budget] at h
    cases fuel with
    | zero => omega
    | succ f =>
      have ht := round w.target (k:=.value)
      cases ws with
      | nil =>
        simp only [entries,List.isEmpty,ite_true,List.append_assoc,List.cons_append,List.nil_append]
        erw [parseEntries,ht (colon :: cap w.op :: gt :: after) f (by omega)]
        rfl
      | cons v vs =>
        rw [entries]
        simp only [List.isEmpty,Bool.false_eq_true,ite_false,List.append_assoc,List.cons_append,
          List.nil_append]
        erw [parseEntries,ht (colon :: cap w.op :: comma :: (entries (v::vs) ++ after)) f (by omega)]
        simp only [follow]
        rw [ih f (by simp) (by omega)]

theorem bracketsRound (ws : List Want) (rest : Stream) (fuel : Nat) (h : budget ws ≤ fuel) :
    parse fuel (brackets ws ++ lp :: rest) = some (ws,lp :: rest) := by
  cases ws with
  | nil => rfl
  | cons w ws => exact entryRound _ _ _ (by simp) h

theorem unambiguous {as bs : List Want} (e : brackets as = brackets bs) : as = bs := by
  have a := bracketsRound as [] _ (Nat.le_max_left (budget as) (budget bs))
  rw [e,bracketsRound bs [] _ (Nat.le_max_right _ _)] at a
  exact (Prod.mk.inj (Option.some.inj a)).1.symm

-- Printing the short form and reading it with the same face recovers
-- the original explicit binders up to permutation, and every target.
def reRead (fixed : List Key) (args : Ty .tail) (res : Ty .value)
    (fuel : Nat) (ts : Stream) : Option (List Key × Header × Stream) := do
  let (ws,rest) ← parse fuel ts
  let h := Header.mk args res ws
  if bound fixed h then some (keys fixed h,h,rest) else none

theorem paste {fixed : List Key} {h : Header} {ks : List Key}
    (ok : bound fixed h = true) (decl : Explicit fixed h ks)
    (fuel : Nat) (b : budget h.wants ≤ fuel) (rest : Stream) :
    ∃ actual, ks.Perm actual ∧ reRead fixed h.args h.result fuel
      (brackets h.wants ++ lp :: rest) = some (actual,h,lp :: rest) := by
  refine ⟨_,uniqueBinders decl,?_⟩
  unfold reRead
  rw [bracketsRound _ _ _ b]
  simp [ok]
end Short.Print
